#!/usr/bin/env python3
"""My Garage in App Store Connect (Dec 22, 2026). Run by .github/workflows/asc-store.yml with STAGE:
  status   read only: the record, versions, what's filled in, builds, review state
This repo is public and so are its run logs: never print a name, phone number or email."""
import os, sys, json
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

if __name__ == '__main__':
    stage = os.environ.get('STAGE') or 'status'
    {'status': status}[stage]()
