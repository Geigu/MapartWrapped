#!/usr/bin/env python3
"""Add country/territory boundaries for uncovered capitals.

Run after build_capital_admin.py: python scripts/build_capital_countries.py PLACES COUNTRIES ADM0_META CACHE_DIR CITIES500_ZIP COUNTRY_ZIP...
"""
import collections
import io
import json
import math
import sys
import zipfile
from pathlib import Path
from build_capital_static import ROOT, contains, norm, rounded
from build_capital_admin import fetch

# GeoNames capital records, cross-checked against the requested capital and country.
PRIORITY_IDS = {'yaren-nr': '7626461', 'south-tarawa-ki': '2110257',
                'city-of-san-marino-sm': '3168070', 'honiara-sb': '2108502',
                'naypyidaw-mm': '6611854', 'st-peter-port-gg': '3042287',
                'city-of-victoria-hk': '1931681', 'el-aaiun-eh': '2462881',
                'fakaofo-tk': '4031110', 'king-edward-point-gs': '3426414'}

# GeoBoundaries territories absent or too coarse in Natural Earth.
BOUNDARY_IDS = {'bq': 'BES', 'gp': 'GLP', 'yt': 'MYT', 'tk': 'TKL', 'ki': 'KIR'}
OSM_TERRITORIES = {'longyearbyen-sj': (1337397, 'Svalbard'),
                   'west-island-cc': (82636, 'Cocos (Keeling) Islands'),
                   'flying-fish-cove-cx': (2177207, 'Christmas Island'),
                   'kralendijk-bq': (2324450, 'Bonaire'),
                   'the-bottom-bq': (2324451, 'Saba'),
                   'oranjestad-bq': (2324452, 'Sint Eustatius')}


def distance_km(point, geom):
    x, y = point
    sx = 111.32 * math.cos(math.radians(y))
    sy = 111.32
    best = float('inf')
    polygons = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
    for polygon in polygons:
        for ring in polygon:
            for a, b in zip(ring, ring[1:]):
                ax, ay = (a[0] - x) * sx, (a[1] - y) * sy
                bx, by = (b[0] - x) * sx, (b[1] - y) * sy
                dx, dy = bx - ax, by - ay
                t = max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) if dx or dy else 0
                best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best


def main():
    capitals = json.loads((ROOT / 'assets/capitals.json').read_text(encoding='utf-8'))['capitals']
    result_path = ROOT / 'assets/capital-static.json'
    result = json.loads(result_path.read_text(encoding='utf-8'))
    preserved = len(result)
    places = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))['features']
    countries = json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'))['features']
    metadata = json.loads(Path(sys.argv[3]).read_text(encoding='utf-8'))
    cache = Path(sys.argv[4])
    cache.mkdir(parents=True, exist_ok=True)
    alternatives = {}
    for meta in metadata:
        if meta['boundaryISO'] in BOUNDARY_IDS.values():
            _, features = fetch(meta, cache)
            if features and len(features) == 1:
                alternatives[meta['boundaryISO']] = (meta, features[0]['geometry'])
    points = collections.defaultdict(list)
    points_by_id = {}
    for path in sys.argv[5:]:
        with zipfile.ZipFile(path) as archive:
            with archive.open(next(name for name in archive.namelist() if name.endswith('.txt') and name != 'readme.txt')) as raw:
                for line in io.TextIOWrapper(raw, encoding='utf-8'):
                    fields = line.rstrip('\n').split('\t')
                    if len(fields) < 19 or fields[6] != 'P':
                        continue
                    points_by_id[fields[0]] = fields
                    for name in {fields[1], fields[2]}:
                        key = (fields[8].casefold(), norm(name))
                        if all(existing[0] != fields[0] for existing in points[key]):
                            points[key].append(fields)
    for capital in capitals:
        if capital['id'] in result:
            continue
        boundaries = [f for f in countries if (f['properties'].get('ISO_A2') or '').casefold() == capital['code'] or
                      (f['properties'].get('ISO_A2') == '-99' and (f['properties'].get('ISO_A2_EH') or '').casefold() == capital['code'])]
        alt = alternatives.get(BOUNDARY_IDS.get(capital['code']))
        if len(boundaries) != 1 and not alt and capital['id'] not in OSM_TERRITORIES:
            print(capital['id'], 'country matches', len(boundaries))
            continue
        matches = points.get((capital['code'], norm(capital['name'])), [])
        preferred = [g for g in matches if g[7] == 'PPLC']
        if len(preferred) == 1:
            matches = preferred
        if capital['id'] in PRIORITY_IDS:
            matches = [points_by_id[PRIORITY_IDS[capital['id']]]]
        if len(matches) == 1:
            f = matches[0]
            if f[8].casefold() != capital['code']:
                continue
            point = [float(f[5]), float(f[4])]
            point_source = 'GeoNames ' + f[0] + ', CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ https://www.geonames.org/' + f[0] + '/'
        else:
            matches = []
            for place in places:
                prop = place['properties']
                names = [v for k, v in prop.items() if (k.startswith('NAME') or k == 'LS_NAME') and isinstance(v, str)]
                if (prop.get('ISO_A2') or '').casefold() == capital['code'] and any(norm(capital['name']) == norm(n) for n in names):
                    matches.append(place)
            preferred = [p for p in matches if p['properties'].get('ADM0CAP') == 1]
            if len(preferred) == 1:
                matches = preferred
            if len(matches) != 1:
                print(capital['id'], 'place matches', len(matches))
                continue
            point = matches[0]['geometry']['coordinates']
            point_source = 'Natural Earth 1:10m Populated Places, public domain https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/'
        center = [round(x, 5) for x in point]
        osm = OSM_TERRITORIES.get(capital['id'])
        if osm:
            geometry = rounded(json.loads((cache / ('osm-' + str(osm[0]) + '.json')).read_text(encoding='utf-8')))
            distance = 0 if geometry and contains(center, geometry) else distance_km(center, geometry) if geometry else float('inf')
            if distance > 1:
                print(capital['id'], 'OSM point outside polygon km', round(distance, 2))
                continue
            label = 'Territory boundary: ' + osm[1] + ' (not a city boundary)'
            source = ('© OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright ; administrative relation https://www.openstreetmap.org/relation/' + str(osm[0]) + ' ; geometry rounded; center: ' + point_source)
            result[capital['id']] = {'geometry': geometry, 'center': center, 'label': label, 'source': source}
            print(capital['id'], 'OSM territory added; outside km', round(distance, 3))
            continue
        geometry = rounded(boundaries[0]['geometry']) if len(boundaries) == 1 else None
        distance = 0 if geometry and contains(center, geometry) else distance_km(center, geometry) if geometry else float('inf')
        used_alt = None
        if distance > 1 and alt:
            meta, alt_geometry = alt
            geometry = rounded(alt_geometry)
            distance = 0 if geometry and contains(center, geometry) else distance_km(center, geometry) if geometry else float('inf')
            used_alt = meta
        # Coastal points may be just offshore in generalized cartographic polygons.
        if distance > 1:
            print(capital['id'], 'point outside polygon km', round(distance, 2))
            continue
        if used_alt:
            source = ('geoBoundaries gbOpen ' + used_alt['boundaryID'] + ' (' + used_alt['boundaryYearRepresented'] + '), simplified and rounded; source: ' + used_alt['boundarySource'] + '; license: ' + used_alt['boundaryLicense'] + '; ' + used_alt['licenseSource'] + '; ' + used_alt['boundarySourceURL'] + '; ' + used_alt['simplifiedGeometryGeoJSON'] + '; center: ' + point_source)
        else:
            source = ('Natural Earth 1:10m Admin 0 Countries, public domain, rounded to 5 decimals; https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/ ; center: ' + point_source)
        label = 'Country/territory boundary: ' + capital['country'] + ' (not a city boundary)'
        result[capital['id']] = {'geometry': geometry, 'center': center, 'label': label, 'source': source}
        print(capital['id'], 'added; outside km', round(distance, 3))
    if len(result) != preserved:
        result_path.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('Preserved', preserved, 'existing entries; added', len(result) - preserved, '; total', len(result), 'of', len(capitals))


if __name__ == '__main__':
    main()
