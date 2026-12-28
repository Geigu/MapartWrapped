#!/usr/bin/env python3
"""Add verified geoBoundaries units to the Natural Earth capital dataset.

Run after build_capital_static.py: python scripts/build_capital_admin.py PLACES ADM1_META ADM2_META CACHE_DIR CITIES500_ZIP VALLETTA_OSM_GEOJSON
"""
import concurrent.futures
import collections
import io
import json
import sys
import urllib.request
import zipfile
from pathlib import Path
from build_capital_static import ROOT, norm, contains, rounded

# A capital's enclosing higher-level administrative unit, never a city boundary.
OVERRIDES = {
    'bern-ch': ('ADM1', ('bern',)),
    'kabul-af': ('ADM1', ('kabul',)),
    'vaduz-li': ('ADM1', ('vaduz',)),
    'male-mv': ('ADM2', ('male',)),
    'moroni-km': ('ADM2', ('Moroni-Bambao',)),
    'suva-fj': ('ADM1', ('Central',)),
    'ngerulmud-pw': ('ADM1', ('Melekeok',)),
    'sri-jayawardenepura-kotte-lk': ('ADM2', ('Colombo District',)),
    'honiara-sb': ('ADM1', ('Capital Territory (Honiara)',)),
    'thimphu-bt': ('ADM1', ('Thimpu',)),
    'lobamba-sz': ('ADM2', ('Inkhundla Lobamba',)),
    'sao-tome-st': ('ADM1', ('São Tomé Province',)),
    'palikir-fm': ('ADM1', ('Pohnpei',)),
    'nuuk-gl': ('ADM1', ('Sermersooq',)),
    'apia-ws': ('ADM1', ('Tuamasaga',)),
    'nuku-alofa-to': ('ADM1', ('Tongatapu',)),
    'kingstown-vc': ('ADM1', ('Saint George',)),
    'roseau-dm': ('ADM1', ('Saint George',)),
    'st-george-s-gd': ('ADM1', ('Saint George',)),
}


def fetch(meta, cache):
    target = cache / (meta['boundaryISO'] + '-' + meta['boundaryType'] + '.json')
    if not target.exists():
        req = urllib.request.Request(meta['simplifiedGeometryGeoJSON'], headers={'User-Agent': 'MapartistWrapped/1.0 (static open data)'})
        try:
            with urllib.request.urlopen(req, timeout=35) as response:
                data = response.read(15000001)
            if len(data) > 15000000:
                return meta, None
            target.write_bytes(data)
        except (OSError, ValueError) as error:
            print('DOWNLOAD FAILED', meta['boundaryISO'], meta['boundaryType'], str(error))
            return meta, None
    try:
        return meta, json.loads(target.read_text(encoding='utf-8'))['features']
    except (ValueError, KeyError):
        return meta, None


def main():
    capitals = json.loads((ROOT / 'assets/capitals.json').read_text(encoding='utf-8'))['capitals']
    result_path = ROOT / 'assets/capital-static.json'
    result = json.loads(result_path.read_text(encoding='utf-8'))
    preserved = len(result)
    places = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))['features']
    iso_counts = collections.defaultdict(collections.Counter)
    for p in places:
        props = p['properties']
        a2, a3 = props.get('ISO_A2'), props.get('ADM0_A3')
        if a2 and a3 and a3 != '-99':
            iso_counts[a2.casefold()][a3] += 1
    geo_index = collections.defaultdict(list)
    with zipfile.ZipFile(sys.argv[5]) as archive, archive.open('cities500.txt') as raw:
        for line in io.TextIOWrapper(raw, encoding='utf-8'):
            fields = line.rstrip('\n').split('\t')
            if len(fields) < 19:
                continue
            country = fields[8].casefold()
            for name in {fields[1], fields[2]}:
                geo_index[(country, norm(name))].append(fields)
    metadata = sum((json.loads(Path(path).read_text(encoding='utf-8')) for path in sys.argv[2:4]), [])
    cache = Path(sys.argv[4])
    cache.mkdir(parents=True, exist_ok=True)
    work = []
    for capital in capitals:
        if capital['id'] in result or capital['id'] == 'valletta-mt':
            continue
        matches = []
        for place in places:
            props = place['properties']
            names = [v for k, v in props.items() if (k.startswith('NAME') or k == 'LS_NAME') and isinstance(v, str)]
            if (props.get('ISO_A2') or '').casefold() == capital['code'] and any(norm(capital['name']) == norm(n) for n in names):
                matches.append(place)
        if len(matches) > 1:
            preferred = [p for p in matches if p['properties'].get('ADM0CAP') == 1]
            if len(preferred) == 1:
                matches = preferred
        place = matches[0] if len(matches) == 1 else None
        geo = geo_index.get((capital['code'], norm(capital['name'])), [])
        preferred = [g for g in geo if g[7] == 'PPLC']
        if len(preferred) == 1:
            geo = preferred
        if len(geo) == 1:
            point = [float(geo[0][5]), float(geo[0][4])]
            point_source = 'GeoNames ' + geo[0][0] + ', CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ https://www.geonames.org/' + geo[0][0] + '/'
        elif place:
            point = place['geometry']['coordinates']
            point_source = 'Natural Earth Populated Places, public domain https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/'
        else:
            continue
        iso = place['properties'].get('ADM0_A3') if place else None
        if not iso or iso == '-99':
            counts = iso_counts[capital['code']]
            iso = counts.most_common(1)[0][0] if len(counts) == 1 else None
        if not iso:
            continue
        work.append((capital, point, iso, point_source))
    needed = [m for m in metadata if any(iso == m['boundaryISO'] for _, _, iso, _ in work)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        downloaded = list(pool.map(lambda m: fetch(m, cache), needed))
    grouped = {}
    for meta, features in downloaded:
        if features is not None:
            grouped.setdefault(meta['boundaryISO'], []).append((meta, features))
    for capital, point, iso, point_source in work:
        found = []
        for meta, features in grouped.get(iso, []):
            for feature in features:
                geom = feature.get('geometry')
                if not geom or geom['type'] not in ('Polygon', 'MultiPolygon'):
                    continue
                if contains(point, geom):
                    name = feature['properties'].get('shapeName', '')
                    found.append((meta, feature, name))
        print(capital['id'], [(m['boundaryType'], n) for m, _, n in found])
        selected = []
        for meta, feature, name in found:
            override = OVERRIDES.get(capital['id'])
            if override:
                match = meta['boundaryType'] == override[0] and norm(name) in {norm(n) for n in override[1]}
            else:
                match = norm(name) == norm(capital['name'])
            if match:
                selected.append((meta, feature, name))
        if not selected:
            continue
        selected.sort(key=lambda x: x[0]['boundaryType'], reverse=True)
        if len(selected) > 1 and selected[0][0]['boundaryType'] == selected[1][0]['boundaryType']:
            continue
        meta, feature, name = selected[0]
        geom = rounded(feature['geometry'])
        center = [round(x, 5) for x in point]
        if not geom or not contains(center, geom):
            continue
        source = ('geoBoundaries gbOpen ' + meta['boundaryID'] + ' (' + meta['boundaryYearRepresented'] + '), simplified and rounded; source: ' + meta['boundarySource'] + '; license: ' + meta['boundaryLicense'] + '; ' + meta['licenseSource'] + '; ' + meta['boundarySourceURL'] + '; ' + meta['simplifiedGeometryGeoJSON'] + '; center: ' + point_source)
        label = 'Administrative area: ' + name + ' (' + meta['boundaryType'] + ' region), ' + capital['country'] + ' (not a city boundary)'
        result[capital['id']] = {'geometry': geom, 'center': center, 'label': label, 'source': source}
    valletta = rounded(json.loads(Path(sys.argv[6]).read_text(encoding='utf-8')))
    center = [14.5141, 35.89968]
    assert valletta and contains(center, valletta)
    result.setdefault('valletta-mt', {
        'geometry': valletta, 'center': center,
        'label': 'Administrative boundary of Valletta, Malta',
        'source': '© OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright ; relation 7510580 https://www.openstreetmap.org/relation/7510580 ; geometry simplified and rounded; center: GeoNames 2562305, CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ https://www.geonames.org/2562305/'
    })
    if len(result) != preserved:
        result_path.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('Preserved', preserved, 'existing entries; added', len(result) - preserved, '; total', len(result), 'of', len(capitals))


if __name__ == '__main__':
    main()
