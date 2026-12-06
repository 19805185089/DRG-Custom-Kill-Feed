"""Serve the built verifier on loopback at http://127.0.0.1:43781/play."""
import argparse
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from shutil import copyfileobj
from urllib.parse import urlsplit

pages = {"en": "Kill-Feed-Preview.html", "zh-CN": "连杀验收台.html"}

class Preview(BaseHTTPRequestHandler):
    def do_GET(self):
        if urlsplit(self.path).path not in ("/","/play") or not self.page.is_file():
            self.send_error(404)
            return
        with self.page.open("rb") as content:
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lang", choices=pages, default="en")
    lang = parser.parse_args().lang
    Preview.page = Path(__file__).resolve().parents[1] / "dist" / lang / pages[lang]
    ThreadingHTTPServer(("127.0.0.1",43781),Preview).serve_forever()
