"""
Generate ``server-cases.json``: schemas with the verdict of MuPIF DB's own schema validation.

The unit tests (``tests/validate.test.js``) check that ``validateSchema`` reports an error exactly for the
schemas MuPIF DB refuses. Run with the Python environment of MuPIF DB, from the MuPIF DB checkout::

    cd mupifDB/mupifDB/api/edm && python /path/to/EDMEditor/tests/data/gen_server_cases.py

It validates every case with ``SchemaSchema`` (as ``POST /api/EDM/{db}/schema`` does when parsing the request)
and adds the checks of the endpoint itself (reserved type names, ``mupifDB/api/main.py``).
"""
import json
import os
import sys

sys.path.insert(0, os.getcwd())  # run from mupifDB/api/edm
import dms3  # the standalone copy of the EDM code of MuPIF DB (mupifDB/api/edm/dms3.py)

#: names refused by POST /api/EDM/{db}/schema besides SchemaSchema (_EDM_RESERVED_TYPES in mupifDB/api/main.py)
RESERVED_TYPES = {'schema', 'blob'}

#: (name, schema, checked by the JavaScript validator); units are checked by the server only
CASES = [
    ('valid example', json.load(open('dms-schema.json')), True),
    ('unknown dtype', {'T': {'x': {'dtype': 'x'}}}, True),
    ('6 dimensions', {'T': {'x': {'shape': [1, 1, 1, 1, 1, 1]}}}, True),
    ('5 dimensions', {'T': {'x': {'shape': [1, 1, 1, 1, 1]}}}, True),
    ('bytes with shape', {'T': {'x': {'dtype': 'bytes', 'shape': [2]}}}, True),
    ('object with shape', {'T': {'x': {'dtype': 'object', 'shape': [2]}}}, True),
    ('link to undefined type', {'T': {'x': {'link': 'U'}}}, True),
    ('link list', {'T': {'x': {'link': 'T', 'shape': [-1]}}}, True),
    ('link with 2 dimensions', {'T': {'x': {'link': 'T', 'shape': [-1, 2]}}}, True),
    ('link with unit', {'T': {'x': {'link': 'T', 'unit': 'm'}}}, True),
    ('link with implicit', {'T': {'x': {'link': 'T', 'implicit': {'a': 'b'}}}}, True),
    ('link with dtype', {'T': {'x': {'link': 'T', 'dtype': 'str'}}}, True),
    ('implicit string and integer', {'T': {'x': {'implicit': {'a': 'b', 'c': 3}}}}, True),
    ('implicit float', {'T': {'x': {'implicit': {'a': 1.5}}}}, True),
    ('implicit list', {'T': {'x': {'implicit': {'a': [1]}}}}, True),
    ('meta other than automatic', {'T': {'meta': {'dtype': 'str'}}}, True),
    ('meta automatic', {'T': {'meta': {'dtype': 'object'}}}, True),
    ('shape zero', {'T': {'x': {'shape': [0]}}}, True),
    ('unit of a string', {'T': {'x': {'dtype': 'str', 'unit': 'm'}}}, True),
    ('attribute name not an identifier', {'T': {'a b': {}}}, True),
    ('type name not an identifier', {'T-1': {'x': {}}}, True),
    ('reserved type schema', {'schema': {'x': {}}}, True),
    ('reserved type blob', {'blob': {'x': {}}}, True),
    ('collection name with $', {'T$': {'x': {}}}, True),
    ('empty type', {'T': {}}, True),
    ('unknown unit', {'T': {'x': {'unit': 'parsecs per fortnight squared'}}}, False),
    ('valid unit expression', {'T': {'x': {'unit': 'kN*m/s2'}}}, False),
]


def verdict(schema):
    """
    :param dict schema: schema document
    :return: (accepted, message) as MuPIF DB would answer (validation of the request body, then the endpoint)
    :rtype: tuple[bool, str]
    """
    try:
        dms3.SchemaSchema.model_validate(json.loads(json.dumps(schema)))
    except Exception as e:
        return False, str(e).split('\n')[0] + ' ' + ' '.join(str(e).split('\n')[1:3])
    if bad := RESERVED_TYPES & set(schema):
        return False, f'Reserved entity type names: {", ".join(sorted(bad))}.'
    # MongoDB refuses collection names with $ (the endpoint fails when the type is first written)
    if bad := [t for t in schema if '$' in t or t.startswith('system.')]:
        return False, f'Invalid MongoDB collection names: {", ".join(bad)}.'
    return True, ''


out = []
for name, schema, checked in CASES:
    accepted, message = verdict(schema)
    out.append({'name': name, 'schema': schema, 'accepted': accepted, 'message': message, 'checkedByClient': checked})
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'server-cases.json')
json.dump(out, open(path, 'w'), indent=1)
print('\n'.join(f'{"accepted" if c["accepted"] else "REFUSED "}  {c["name"]}  {c["message"][:90]}' for c in out))
