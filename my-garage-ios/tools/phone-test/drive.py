"""Adds a small script to the test copy of the app's page (never the shipped one): SCENE=apple taps Sign in with Apple,
SCENE=facebook taps Post for a sample item through the app's own fbPost()."""
import sys, base64, json, pathlib
page, scene, photo = pathlib.Path(sys.argv[1]), sys.argv[2], pathlib.Path(sys.argv[3])
s = page.read_text(); mark = '<script id="phone-test">'; s = s.split(mark)[0] if mark in s else s
hook = 'let fbBusy = false;'; assert s.count(hook) == 1, 'fbPost moved'  # the app's code is a module, so hand the test its function
s = s.replace(hook, hook + ' window.__fbPost = it => fbPost(it);') if '__fbPost' not in s else s
pic = 'data:image/jpeg;base64,' + base64.b64encode(photo.read_bytes()).decode()
item = {'id': 't1', 'title': 'Blue Running Sneakers Size 10', 'price': 65, 'description': 'Blue knit running sneakers in size 10. Light wear on the sole, clean uppers.', 'condition': 'Good', 'flaws': [], 'photos': ['p1', 'p2']}
js = {'apple': 'const tap=()=>{const b=document.querySelector("#apple-in");b&&!b.hidden?setTimeout(()=>b.click(),3000):setTimeout(tap,300)};tap();',
      'facebook': 'const PIC=%s,rf=window.fetch;window.fetch=(u,o)=>String(u).includes("/_blob/")?rf(PIC):rf(u,o);const go=()=>window.__fbPost?window.__fbPost(%s):setTimeout(go,300);setTimeout(go,4000);' % (json.dumps(pic), json.dumps(item))}[scene]
page.write_text(s + mark + js + '</script>')
