import os
import threading
import http.server
import socketserver
import webview

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

class Api:
    def capture_screen(self):
        try:
            import pyautogui
            import io, base64
            img = pyautogui.screenshot()
            buf = io.BytesIO()
            img.save(buf, format='PNG')
            return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode('utf-8')
        except Exception as e:
            print("Capture error:", e)
            return None

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)
    def log_message(self, format, *args):
        pass

def start_server():
    with socketserver.TCPServer(("127.0.0.1", 0), QuietHandler) as httpd:
        port = httpd.server_address[1]
        server_ready.append(port)
        server_event.set()
        httpd.serve_forever()

server_ready = []
server_event = threading.Event()
threading.Thread(target=start_server, daemon=True).start()
server_event.wait()

url = f"http://127.0.0.1:{server_ready[0]}/index.html"

api = Api()
window = webview.create_window(
    title="Digital Board",
    url=url,
    width=1280,
    height=800,
    resizable=True,
    js_api=api
)

webview.start(gui="edgechromium", debug=False)