# Local development

The public site is designed to run from an HTTP origin. Opening pages directly
with `file://` is not a supported validation workflow because browsers assign
local files unique security origins and do not apply the deployment headers.

From the repository root, either double-click `start-local.bat` or run:

```powershell
python tests/serve_with_headers.py 4176
```

Then open:

```text
http://127.0.0.1:4176/
http://127.0.0.1:4176/feedback.html
http://127.0.0.1:4176/ahmedabad-live-singer-band.html
```

The local server applies the repository `_headers` rules so CSP and other
security headers can be tested without weakening production policy.

