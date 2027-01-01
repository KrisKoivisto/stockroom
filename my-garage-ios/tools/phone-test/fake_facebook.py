"""A stand-in for facebook.com on the test Mac (ios-phone-test.yml): a sign-in page, a feed, and a listing form with the same kind of
boxes. Checks the app's Facebook screen: it comes back to the form after sign-in, fills it, attaches the photos and never taps Publish.
Everything the form holds is sent back here and written to the log. Not Facebook's own code; only our own test page."""
import http.server, ssl, sys, json
LOG = open(sys.argv[3], 'a', buffering=1)
CSS = '<meta name=viewport content="width=device-width"><style>body{font:18px -apple-system;margin:0;padding:24px;background:#f0f2f5}h1{font-size:24px}label{display:block;background:#fff;border:1px solid #ccc;border-radius:8px;padding:8px 12px;margin:10px 0}label span{font-size:13px;color:#666;display:block}input,textarea{border:0;font:18px -apple-system;width:100%;outline:0}img{width:110px;height:110px;object-fit:cover;border-radius:8px;margin-right:8px}button{background:#0866ff;color:#fff;border:0;border-radius:8px;padding:12px 24px;font-size:18px}</style>'
LOGIN = CSS + '<h1>TEST PAGE, not Facebook: sign in</h1><script>setTimeout(()=>{document.cookie="c_user=1;path=/;max-age=3600";location.href="/"},2500)</script>'
FEED = CSS + '<h1>TEST PAGE: the feed</h1><p>The app should go back to the form from here.</p>'
MARKET = CSS + '<h1>TEST PAGE: public Marketplace, signed out</h1>'
FORM = CSS + '''<h1>TEST PAGE: Item for sale</h1><div id=pics></div><input type=file id=f multiple accept="image/*,image/heif,image/heic" style="display:none"><div id=r></div>
<div role=button id=more style="margin:12px 0;font-weight:600"><span>More details</span></div><div id=d></div><button id=pub>Publish</button><script>
const S={title:"",price:"",description:"",photos:[],published:0},say=()=>fetch("/state",{method:"POST",body:JSON.stringify(S)});
const box=(k,l,t)=>{const a=document.createElement("label");a.innerHTML="<span>"+l+"</span>";const e=document.createElement(t||"input");if(!t)e.type="text";e.oninput=()=>{S[k]=e.value;say()};a.append(e);return a};
setTimeout(()=>{r.append(box("title","Title"),box("price","Price"))},1800); // Facebook builds its form late
more.onclick=()=>{if(!d.childNodes.length)d.append(box("description","Description","textarea"))};
f.onchange=()=>{S.photos=[...f.files].map(x=>x.name+" "+x.type+" "+x.size);for(const x of f.files){const i=new Image;i.onload=()=>{S.photos.push("drawn "+i.naturalWidth);say()};i.src=URL.createObjectURL(x);pics.append(i)}say()};
pub.onclick=()=>{S.published++;say()};</script>'''
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, body, code=200, head=()):
        self.send_response(code); self.send_header('content-type', 'text/html; charset=utf-8')
        for k, v in head: self.send_header(k, v)
        b = body.encode(); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p = self.path.split('?')[0]; LOG.write('GET %s %s\n' % (self.headers.get('host'), p))
        if 'c_user=' not in (self.headers.get('cookie') or ''): # like the real one (checked Jan 1, 2027): no sign-in page unless you ask for it
            if p.startswith('/login'): return self.out(LOGIN)
            return self.out(MARKET) if p == '/marketplace/' else self.out('', 302, [('location', '/marketplace/')])
        self.out(FORM if p.startswith('/marketplace/create') else FEED)
    def do_POST(self):
        b = self.rfile.read(int(self.headers.get('content-length') or 0)).decode(); LOG.write('STATE %s\n' % b); self.out('ok')
s = http.server.ThreadingHTTPServer(('127.0.0.1', 443), H)
c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(sys.argv[1], sys.argv[2]); s.socket = c.wrap_socket(s.socket, server_side=True); s.serve_forever()
