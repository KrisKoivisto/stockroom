"""Adds a small script to the test copy of the app's page (never the shipped one): SCENE=apple taps Sign in with Apple,
SCENE=facebook taps Post for a sample item through the app's own fbPost()."""
import sys, base64, json, pathlib
page, scene, photo = pathlib.Path(sys.argv[1]), sys.argv[2], pathlib.Path(sys.argv[3])
s = page.read_text(); mark = '<script id="phone-test">'; s = s.split(mark)[0] if mark in s else s
pic = 'data:image/jpeg;base64,' + base64.b64encode(photo.read_bytes()).decode()
item = {'id': 't1', 'title': 'Blue Running Sneakers Size 10', 'price': 65, 'description': 'Blue knit running sneakers in size 10. Light wear on the sole, clean uppers.', 'condition': 'Good', 'flaws': [], 'photos': ['p1', 'p2']}
js = {'apple': 'setTimeout(()=>document.querySelector("#apple-in").click(),6000);',
      'facebook': 'const PIC=%s,rf=window.fetch;window.fetch=(u,o)=>String(u).includes("/_blob/")?rf(PIC):rf(u,o);setTimeout(()=>fbPost(%s),6000);' % (json.dumps(pic), json.dumps(item))}[scene]
page.write_text(s + mark + js + '</script>')
