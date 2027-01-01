#!/usr/bin/env python3
"""My Garage in App Store Connect (Dec 22, 2026). Run by .github/workflows/asc-store.yml with STAGE:
  status   read only: the record, versions, what's filled in, builds, review state
  promo    changes the hook line on the live page, no review needed
  pull     takes a waiting submission back out of Apple's queue
  prep     text, screenshots, categories, age rating, price (free), United States, review contact and notes, newest build
  submit   send that version to App Review
submit and promo are locked: they refuse to run without store/approved/<version>.json (see approved()).
The version number is "version" in store/listing.json. Build it first: my-garage-ios.yml with the same version.
This repo is public and so are its run logs: never print a name, phone number or email."""
import os, sys, json, glob, hashlib, time, urllib.request, urllib.error, io, contextlib, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asc

BUNDLE = 'com.kriskoivisto.garage'

def get(path):
    r = asc.call('GET', path, soft=True)
    return r or {}

def app_id():
    return asc.call('GET', 'apps?filter[bundleId]=' + BUNDLE)['data'][0]['id']

def filled(attrs, keys):
    return ', '.join('%s=%s' % (k, 'yes' if attrs.get(k) not in (None, '') else 'no') for k in keys)

def status():
    a = asc.call('GET', 'apps?filter[bundleId]=' + BUNDLE)['data'][0]
    aid = a['id']; at = a['attributes']
    print('app', aid, '| name:', at.get('name'), '| locale:', at.get('primaryLocale'), '| content rights:', at.get('contentRightsDeclaration'))
    for i in get('apps/%s/appInfos' % aid).get('data', []):
        print('appInfo', i['id'], i['attributes'].get('state') or i['attributes'].get('appStoreState'), '| age rating', i['attributes'].get('appStoreAgeRating'))
        for k in ('primaryCategory', 'secondaryCategory'):
            c = get('appInfos/%s/%s' % (i['id'], k)).get('data'); print('  ', k, c and c['id'])
        for l in get('appInfos/%s/appInfoLocalizations' % i['id']).get('data', []):
            x = l['attributes']; print('  ', x.get('locale'), '| name:', x.get('name'), '| subtitle:', x.get('subtitle'), '| privacy url:', x.get('privacyPolicyUrl'))
    for v in get('apps/%s/appStoreVersions?limit=5' % aid).get('data', []):
        x = v['attributes']; vid = v['id']
        print('version', x.get('versionString'), x.get('platform'), x.get('appStoreState'), x.get('releaseType'), '| copyright set:', bool(x.get('copyright')))
        b = get('appStoreVersions/%s/build' % vid).get('data'); print('   attached build:', b and b['attributes'].get('version'))
        for l in get('appStoreVersions/%s/appStoreVersionLocalizations' % vid).get('data', []):
            y = l['attributes']; print('  ', y.get('locale'), filled(y, ['description', 'keywords', 'supportUrl', 'marketingUrl', 'promotionalText']))
            for s in get('appStoreVersionLocalizations/%s/appScreenshotSets' % l['id']).get('data', []):
                n = len(get('appScreenshotSets/%s/appScreenshots?limit=20' % s['id']).get('data', []))
                print('     screenshots', s['attributes'].get('screenshotDisplayType'), n)
        d = get('appStoreVersions/%s/appStoreReviewDetail' % vid).get('data')
        print('   review detail:', filled(d['attributes'], ['contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail', 'notes']) if d else 'none')
    d = get('apps/%s/betaAppReviewDetail' % aid).get('data')
    print('beta review detail:', filled(d['attributes'], ['contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail']) if d else 'none')
    for b in get('builds?filter[app]=%s&sort=-uploadedDate&limit=4&include=preReleaseVersion' % aid).get('data', []):
        x = b['attributes']; print('build', x.get('version'), x.get('processingState'), (x.get('uploadedDate') or '')[:16], 'expired' if x.get('expired') else '')
    sched = get('apps/%s/appPriceSchedule' % aid).get('data'); print('price schedule:', bool(sched))
    av = get('apps/%s/appAvailabilityV2' % aid).get('data'); print('availability set:', bool(av))
    for r in get('apps/%s/reviewSubmissions?limit=5' % aid).get('data', []):
        print('review submission', r['attributes'].get('state'), (r['attributes'].get('submittedDate') or '')[:16])

def send(method, path, kind, attrs=None, rels=None, rid=None, extra=None):
    data = {'type': kind}
    if rid: data['id'] = rid
    if attrs is not None: data['attributes'] = attrs
    if rels: data['relationships'] = {k: {'data': v} for k, v in rels.items()}
    body = {'data': data}
    if extra: body.update(extra)
    r = asc.call(method, path, body, soft=True)
    print(' ', method, kind, 'ok' if r is not None else 'FAILED')
    return r

def ref(t, i):
    return {'type': t, 'id': i}

def quietly(fn):
    """These logs are public, and Apple's error text can quote the value it refused (a phone number). Print only codes and field names."""
    err = io.StringIO()
    with contextlib.redirect_stderr(err):
        r = fn()
    if r is None:
        for code, field in re.findall(r'"code"\s*:\s*"([A-Z_.]+)"|"pointer"\s*:\s*"([^"]+)"', err.getvalue()):
            print('   apple:', code or field)
    return r

def upload(set_id, path):
    raw = open(path, 'rb').read()
    b = asc.call('POST', 'appScreenshots', {'data': {'type': 'appScreenshots', 'attributes': {'fileName': os.path.basename(path), 'fileSize': len(raw)},
        'relationships': {'appScreenshotSet': {'data': ref('appScreenshotSets', set_id)}}}})['data']
    for op in b['attributes']['uploadOperations']:
        rq = urllib.request.Request(op['url'], data=raw[op['offset']:op['offset'] + op['length']], headers={h['name']: h['value'] for h in op['requestHeaders']}, method=op['method'])
        urllib.request.urlopen(rq, timeout=120).read()
    asc.call('PATCH', 'appScreenshots/' + b['id'], {'data': {'type': 'appScreenshots', 'id': b['id'], 'attributes': {'uploaded': True, 'sourceFileChecksum': hashlib.md5(raw).hexdigest()}}})
    return b['id']

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'store')

def listing():
    return json.load(open(os.path.join(HERE, 'listing.json')))

SEEN = ('version', 'whatsNew', 'subtitle', 'promotionalText', 'description')  # the words customers read

def fingerprint():
    """One code for everything customers would see: the words above and every store picture."""
    h = hashlib.sha256(json.dumps([listing().get(k) for k in SEEN]).encode())
    for f in sorted(glob.glob(os.path.join(HERE, 'iphone', '*.jpg')) + glob.glob(os.path.join(HERE, 'ipad', '*.jpg'))):
        h.update(os.path.basename(f).encode()); h.update(open(f, 'rb').read())
    return h.hexdigest()[:16]

def approved():
    """Kris's lock (Dec 31, 2026). Nothing goes to the App Store until he has seen a picture of it and said yes.
    store/approved/<version>.json holds: picture (a file beside it, the one he saw), yes (his own words), date, and seen
    (the code this prints). Change a word or a picture after his yes and the code no longer matches, so it asks again.
    Never write that file without his actual words."""
    want = listing()['version']; d = os.path.join(HERE, 'approved'); f = os.path.join(d, want + '.json')
    if not os.path.exists(f): sys.exit('LOCKED: Kris has not approved %s. Show him the picture first. Code for this version: %s' % (want, fingerprint()))
    a = json.load(open(f))
    for k in ('picture', 'yes', 'date', 'seen'):
        if not str(a.get(k) or '').strip(): sys.exit('LOCKED: approved/%s.json has no "%s".' % (want, k))
    if not os.path.isfile(os.path.join(d, os.path.basename(a['picture']))): sys.exit('LOCKED: the picture he saw is not in store/approved/.')
    if a['seen'] != fingerprint(): sys.exit('LOCKED: the words or pictures changed since his yes. Show him again. Code now: %s' % fingerprint())
    print('approved by Kris', a['date'])

def version(aid, make=False):
    """The store version named in store/listing.json. prep makes it when it isn't there yet; nothing falls back to an older one."""
    want = listing()['version']
    for x in get('apps/%s/appStoreVersions?filter[platform]=IOS&limit=20' % aid).get('data', []):
        if x['attributes'].get('versionString') == want: return x['id']
    if not make: sys.exit('Version %s is not in App Store Connect yet. Run prep first.' % want)
    print('  new version', want)
    return send('POST', 'appStoreVersions', 'appStoreVersions', {'platform': 'IOS', 'versionString': want, 'releaseType': 'AFTER_APPROVAL'}, {'app': ref('apps', aid)})['data']['id']

def contact(aid):
    """The App Review contact already on another app in this account. Never printed."""
    keys = ('contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail')
    for a in asc.call('GET', 'apps?limit=50')['data']:
        if a['id'] == aid: continue
        for v in get('apps/%s/appStoreVersions?limit=3' % a['id']).get('data', []):
            d = get('appStoreVersions/%s/appStoreReviewDetail' % v['id']).get('data')
            if d and all(d['attributes'].get(k) for k in keys):
                print('  review contact: copied from another app in the account')
                return {k: d['attributes'][k] for k in keys}
    return {}

def prep():
    here = HERE; L = listing()
    aid = app_id()
    # Only a build made as this version can go with it, so check that before touching the store page.
    b = get('builds?filter[app]=%s&filter[processingState]=VALID&filter[expired]=false&filter[preReleaseVersion.version]=%s&sort=-uploadedDate&limit=1' % (aid, L['version'])).get('data')
    if not b: sys.exit('No finished TestFlight build of version %s yet, so nothing was changed.' % L['version'])
    b = b[0]
    vid = version(aid, make=True)
    send('PATCH', 'apps/' + aid, 'apps', {'contentRightsDeclaration': 'USES_THIRD_PARTY_CONTENT'}, rid=aid)
    for i in get('apps/%s/appInfos' % aid).get('data', []):
        if (i['attributes'].get('state') or i['attributes'].get('appStoreState')) in ('READY_FOR_DISTRIBUTION', 'READY_FOR_SALE'): continue  # the live page, locked
        for l in get('appInfos/%s/appInfoLocalizations' % i['id']).get('data', []):
            send('PATCH', 'appInfoLocalizations/' + l['id'], 'appInfoLocalizations', {'privacyPolicyUrl': L['privacyPolicyUrl'], 'subtitle': L['subtitle']}, rid=l['id'])
        send('PATCH', 'appInfos/' + i['id'], 'appInfos', rels={'primaryCategory': ref('appCategories', 'SHOPPING'), 'secondaryCategory': ref('appCategories', 'UTILITIES')}, rid=i['id'])
        d = get('appInfos/%s/ageRatingDeclaration' % i['id']).get('data')
        if d:
            off = ['advertising', 'ageAssurance', 'gambling', 'healthOrWellnessTopics', 'lootBox', 'messagingAndChat', 'parentalControls', 'socialMedia', 'unrestrictedWebAccess', 'userGeneratedContent']
            none = ['alcoholTobaccoOrDrugUseOrReferences', 'contests', 'gamblingSimulated', 'gunsOrOtherWeapons', 'medicalOrTreatmentInformation', 'profanityOrCrudeHumor',
                    'sexualContentGraphicAndNudity', 'sexualContentOrNudity', 'horrorOrFearThemes', 'matureOrSuggestiveThemes', 'violenceCartoonOrFantasy',
                    'violenceRealisticProlongedGraphicOrSadistic', 'violenceRealistic']
            # The Facebook screen only reaches sign-in and the listing form (FacebookPostPlugin.swift), so no social feed and no open web.
            attrs = {k: False for k in off}; attrs.update({k: 'NONE' for k in none})
            send('PATCH', 'ageRatingDeclarations/' + d['id'], 'ageRatingDeclarations', attrs, rid=d['id'])
    send('PATCH', 'appStoreVersions/' + vid, 'appStoreVersions', {'copyright': L['copyright'], 'releaseType': 'AFTER_APPROVAL'}, rid=vid)
    loc = get('appStoreVersions/%s/appStoreVersionLocalizations' % vid)['data'][0]; lid = loc['id']
    send('PATCH', 'appStoreVersionLocalizations/' + lid, 'appStoreVersionLocalizations', {k: L[k] for k in ('description', 'keywords', 'supportUrl', 'promotionalText') + (('whatsNew',) if L['version'] != '1.0' else ())}, rid=lid)
    sets = {t['attributes']['screenshotDisplayType']: t['id'] for t in get('appStoreVersionLocalizations/%s/appScreenshotSets' % lid).get('data', [])}
    for disp, folder in (('APP_IPHONE_67', 'iphone'), ('APP_IPAD_PRO_3GEN_129', 'ipad')):
        sid = sets.get(disp) or send('POST', 'appScreenshotSets', 'appScreenshotSets', {'screenshotDisplayType': disp},
                                     {'appStoreVersionLocalization': ref('appStoreVersionLocalizations', lid)})['data']['id']
        for z in get('appScreenshotSets/%s/appScreenshots?limit=20' % sid).get('data', []):
            asc.call('DELETE', 'appScreenshots/' + z['id'], soft=True)
        ids = [upload(sid, f) for f in sorted(glob.glob(os.path.join(here, folder, '*.jpg')))]
        asc.call('PATCH', 'appScreenshotSets/%s/relationships/appScreenshots' % sid, {'data': [ref('appScreenshots', i) for i in ids]}, soft=True)
        print('  screenshots', disp, len(ids))
    attrs = contact(aid); attrs.update({'demoAccountRequired': False, 'notes': L['reviewNotes']})
    d = get('appStoreVersions/%s/appStoreReviewDetail' % vid).get('data')
    if d: quietly(lambda: send('PATCH', 'appStoreReviewDetails/' + d['id'], 'appStoreReviewDetails', attrs, rid=d['id']))
    else: quietly(lambda: send('POST', 'appStoreReviewDetails', 'appStoreReviewDetails', attrs, {'appStoreVersion': ref('appStoreVersions', vid)}))
    prices = [x['attributes'].get('customerPrice') for x in get('appPriceSchedules/%s/manualPrices?include=appPricePoint&limit=10' % aid).get('included', []) if x['type'] == 'appPricePoints']
    print('  price now:', prices)
    if not prices or any(float(p) != 0 for p in prices):
        pts = asc.call('GET', 'apps/%s/appPricePoints?filter[territory]=USA&limit=5' % aid)['data']
        free = [p for p in pts if float(p['attributes']['customerPrice']) == 0][0]['id']
        send('POST', 'appPriceSchedules', 'appPriceSchedules', rels={'app': ref('apps', aid), 'baseTerritory': ref('territories', 'USA'), 'manualPrices': [ref('appPrices', '${p}')]},
             extra={'included': [{'type': 'appPrices', 'id': '${p}', 'attributes': {'startDate': None}, 'relationships': {'appPricePoint': {'data': ref('appPricePoints', free)}}}]})
    if not get('apps/%s/appAvailabilityV2' % aid).get('data'):
        ts = [t['id'] for t in asc.call('GET', 'territories?limit=200')['data']]
        inc = [{'type': 'territoryAvailabilities', 'id': '${%s}' % t, 'attributes': {'available': t == 'USA'}, 'relationships': {'territory': {'data': ref('territories', t)}}} for t in ts]
        body = {'data': {'type': 'appAvailabilities', 'attributes': {'availableInNewTerritories': False}, 'relationships': {
            'app': {'data': ref('apps', aid)}, 'territoryAvailabilities': {'data': [ref('territoryAvailabilities', x['id']) for x in inc]}}}, 'included': inc}
        old, asc.API = asc.API, asc.API.replace('/v1/', '/v2/')
        try: print('  United States only:', 'ok' if asc.call('POST', 'appAvailabilities', body, soft=True) is not None else 'FAILED')
        finally: asc.API = old
    print('  newest valid build', b['attributes'].get('version'))
    send_build = asc.call('PATCH', 'appStoreVersions/%s/relationships/build' % vid, {'data': ref('builds', b['id'])}, soft=True)
    print('  build attached', 'ok' if send_build is not None else 'FAILED')

def submit():
    approved()
    aid = app_id(); vid = version(aid)
    open_ = [r for r in get('apps/%s/reviewSubmissions?limit=10' % aid).get('data', []) if r['attributes'].get('state') == 'READY_FOR_REVIEW']
    rs = open_[0]['id'] if open_ else send('POST', 'reviewSubmissions', 'reviewSubmissions', {'platform': 'IOS'}, {'app': ref('apps', aid)})['data']['id']
    # Asked by hand, to list every reason Apple gives (codes and titles only; asc.call cuts its message short).
    body = {'data': {'type': 'reviewSubmissionItems', 'relationships': {'reviewSubmission': {'data': ref('reviewSubmissions', rs)}, 'appStoreVersion': {'data': ref('appStoreVersions', vid)}}}}
    rq = urllib.request.Request(asc.API + 'reviewSubmissionItems', data=json.dumps(body).encode(), method='POST',
                                headers={'Authorization': 'Bearer ' + asc.token(), 'Content-Type': 'application/json'})
    try:
        urllib.request.urlopen(rq, timeout=60).read(); print('  version added')
    except urllib.error.HTTPError as e:
        why = [(x.get('code'), x.get('title')) for err in json.loads(e.read()).get('errors', [])
               for group in ((err.get('meta') or {}).get('associatedErrors') or {'': [err]}).values() for x in group]
        for code, title in why: print('  missing:', code, '|', title)
        if not all('ALREADY' in (c or '') for c, _ in why): sys.exit('Not submitted: %d thing(s) missing, listed above.' % len(why))
    r = send('PATCH', 'reviewSubmissions/' + rs, 'reviewSubmissions', {'submitted': True}, rid=rs)
    if r is None: sys.exit('Not submitted. Apple said why just above.')
    print('submitted:', r['data']['attributes'].get('state'))

def pull():  # take the version back out of Apple's queue, so a new build can go in
    aid = app_id()
    for r in get('apps/%s/reviewSubmissions?limit=10' % aid).get('data', []):
        if r['attributes'].get('state') == 'WAITING_FOR_REVIEW':
            x = send('PATCH', 'reviewSubmissions/' + r['id'], 'reviewSubmissions', {'canceled': True}, rid=r['id'])
            print('pulled:', x and x['data']['attributes'].get('state')); return
    sys.exit('Nothing is waiting for review, so nothing was pulled.')

def promo():  # the one line of store copy Apple lets us change on the live page with no review
    approved()
    aid = app_id()
    for v in get('apps/%s/appStoreVersions?filter[platform]=IOS&limit=20' % aid).get('data', []):
        if v['attributes'].get('appStoreState') == 'READY_FOR_SALE':
            for l in get('appStoreVersions/%s/appStoreVersionLocalizations' % v['id'])['data']:
                r = send('PATCH', 'appStoreVersionLocalizations/' + l['id'], 'appStoreVersionLocalizations', {'promotionalText': listing()['promotionalText']}, rid=l['id'])
                if r is None: sys.exit('Apple did not take it.')
            print('live hook line updated on', v['attributes'].get('versionString')); return
    sys.exit('No live version found.')

if __name__ == '__main__':
    stage = os.environ.get('STAGE') or 'status'
    {'status': status, 'prep': prep, 'submit': submit, 'pull': pull, 'promo': promo}[stage]()
