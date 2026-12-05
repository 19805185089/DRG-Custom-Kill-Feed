"""Serve the built verifier on loopback at http://127.0.0.1:43781/play."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from shutil import copyfileobj
from urllib.parse import urlsplit

page=Path(__file__).resolve().parents[1]/"dist/连杀验收台.html"

class Preview(BaseHTTPRequestHandler):
    def do_GET(self):
        if urlsplit(self.path).path not in ("/","/play") or not page.is_file():
            self.send_error(404)
            return
        with page.open("rb") as content:
            self.send_response(200)
            self.send_header("Content-Type","text/html; charset=utf-8")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(page.stat().st_size))
            self.end_headers()
            try:
                copyfileobj(content,self.wfile)
            except (BrokenPipeError,ConnectionResetError):
                pass

if __name__=="__main__":
    ThreadingHTTPServer(("127.0.0.1",43781),Preview).serve_forever()
