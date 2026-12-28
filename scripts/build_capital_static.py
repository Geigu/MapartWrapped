#!/usr/bin/env python3
"""Build static capital urban areas from Natural Earth 10m GeoJSON files.

Usage: python scripts/build_capital_static.py PLACES.geojson URBAN_AREAS.geojson
"""
import json
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ('Natural Earth 1:10m Urban Areas and Populated Places, public domain; '
          'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-urban-area/ ; '
          'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/ ; '
          'https://www.naturalearthdata.com/about/terms-of-use/')


def norm(value):
    return ''.join(c for c in unicodedata.normalize('NFKD', value.casefold()) if c.isalnum() and not unicodedata.combining(c))


def in_ring(point, ring):
    x, y = point
    inside = False
    previous = ring[-1]
    for current in ring:
        x1, y1 = previous
        x2, y2 = current
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
        previous = current
    return inside


def contains(point, geometry):
    polygons = [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']
    return any(in_ring(point, p[0]) and not any(in_ring(point, hole) for hole in p[1:]) for p in polygons)


def rounded(geometry):
    def ring(points):
        result = []
        for point in points:
            p = [round(point[0], 5), round(point[1], 5)]
            if not result or p != result[-1]:
                result.append(p)
        return result if len(result) >= 4 and result[0] == result[-1] else []
    polygons = [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']
    cleaned = []
    for polygon in polygons:
        exterior = ring(polygon[0])
        if exterior:
            cleaned.append([exterior] + [r for hole in polygon[1:] if (r := ring(hole))])
    if not cleaned:
        return None
    return {'type': 'Polygon', 'coordinates': cleaned[0]} if geometry['type'] == 'Polygon' else {'type': 'MultiPolygon', 'coordinates': cleaned}


def main():
    capitals = json.loads((ROOT / 'assets/capitals.json').read_text(encoding='utf-8'))['capitals']
    places = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))['features']
    urban = json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'))['features']
    result_path = ROOT / 'assets/capital-static.json'
    result = json.loads(result_path.read_text(encoding='utf-8')) if result_path.exists() else {}
    preserved = len(result)
    missing = []
    for capital in capitals:
        if capital['id'] in result:
            continue
        name = norm(capital['name'])
        candidates = []
        for place in places:
            props = place['properties']
            if (props.get('ISO_A2') or '').casefold() != capital['code'].casefold():
                continue
            names = [v for k, v in props.items() if (k.startswith('NAME') or k == 'LS_NAME') and isinstance(v, str)]
            if any(name == norm(n) for n in names):
                candidates.append(place)
        if len(candidates) > 1:
            national_capitals = [p for p in candidates if p['properties'].get('ADM0CAP') == 1]
            if len(national_capitals) == 1:
                candidates = national_capitals
        if len(candidates) != 1:
            missing.append((capital['id'], 'place matches: ' + str(len(candidates))))
            continue
        point = candidates[0]['geometry']['coordinates']
        matches = []
        for area in urban:
            left, bottom, right, top = area['bbox']
            if left <= point[0] <= right and bottom <= point[1] <= top and contains(point, area['geometry']):
                matches.append(area)
        if len(matches) != 1:
            missing.append((capital['id'], 'containing urban areas: ' + str(len(matches))))
            continue
        geometry = rounded(matches[0]['geometry'])
        if geometry is None or not contains(point, geometry):
            missing.append((capital['id'], 'geometry lost after rounding'))
            continue
        assert contains([round(x, 5) for x in point], geometry)
        result[capital['id']] = {'geometry': geometry, 'center': [round(x, 5) for x in point],
                                 'label': 'Contiguous urban area around ' + capital['name'] + ', ' + capital['country'] + ' (not an administrative boundary)',
                                 'source': SOURCE}
    if len(result) != preserved:
        result_path.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('Preserved', preserved, 'existing entries; added', len(result) - preserved, '; total', len(result), 'of', len(capitals))
    print('\n'.join(f'{name}: {reason}' for name, reason in missing))


if __name__ == '__main__':
    main()
