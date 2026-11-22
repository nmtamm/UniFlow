import os
import re
import base64
import shutil

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
FRONTEND_DIR = os.path.join(SCRIPT_DIR, "src", "frontend")
DIST_DIR = os.path.join(FRONTEND_DIR, "dist")
DOCS_DIR = os.path.join(SCRIPT_DIR, "docs", "ui-prototype")
PREPARED_DOCS_DIR = os.path.join(SCRIPT_DIR, "prepared_docs", "ui-prototype")
ROOT_PROTOTYPE_DIR = os.path.join(os.path.dirname(SCRIPT_DIR), "UI Prototype")

# 1. Read built CSS and JS
assets_dir = os.path.join(DIST_DIR, "assets")
css_file = [f for f in os.listdir(assets_dir) if f.endswith(".css")][0]
js_file = [f for f in os.listdir(assets_dir) if f.endswith(".js")][0]

css_path = os.path.join(assets_dir, css_file)
js_path = os.path.join(assets_dir, js_file)

with open(css_path, "r", encoding="utf-8") as f:
    compiled_css = f.read()

with open(js_path, "r", encoding="utf-8") as f:
    compiled_js = f.read()

# 2. Base64 encode PNG assets
giraffe_file = [f for f in os.listdir(assets_dir) if "cute-giraffe" in f][0]
planning_file = [f for f in os.listdir(assets_dir) if "planning-list" in f][0]

with open(os.path.join(assets_dir, giraffe_file), "rb") as f:
    giraffe_b64 = "data:image/png;base64," + base64.b64encode(f.read()).decode("ascii")

with open(os.path.join(assets_dir, planning_file), "rb") as f:
    planning_b64 = "data:image/png;base64," + base64.b64encode(f.read()).decode("ascii")

# 3. Read existing Style 1 and Style 2 templates
existing_style1_path = os.path.join(DOCS_DIR, "UI Prototype - Style 1.html")
existing_style2_path = os.path.join(DOCS_DIR, "UI Prototype - Style 2.html")

with open(existing_style1_path, "r", encoding="utf-8") as f:
    existing_style1 = f.read()

with open(existing_style2_path, "r", encoding="utf-8") as f:
    existing_style2 = f.read()

# Extract comments
comment1 = re.search(r"<!--[\s\S]*?-->", existing_style1).group(0)
comment2 = re.search(r"<!--[\s\S]*?-->", existing_style2).group(0)

# Extract font licenses
license1 = re.search(r'<script type="text/plain" id="embedded-font-license">[\s\S]*?</script>', existing_style1).group(0)
license2 = re.search(r'<script type="text/plain" id="embedded-font-license">[\s\S]*?</script>', existing_style2).group(0)

# Extract embedded font styles
fonts1 = re.search(r"<style>@font-face[\s\S]*?</style>", existing_style1).group(0)
fonts2 = re.search(r"<style>@font-face[\s\S]*?</style>", existing_style2).group(0)

# Extract editorial style from Style 2
editorial_style = re.search(r'<style id="editorial-style">[\s\S]*?</style>', existing_style2).group(0)

# Reduced motion style
reduced_motion_style = """<style>
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
</style>"""

# Focus trap helper script for Style 2
trap_focus_script = """;
// Keep keyboard focus within an open dialog or the mobile navigation drawer.
(() => {
  const visibleControls = (root) =>
    Array.from(
      root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter((el) => !el.disabled && el.offsetParent !== null);
  document.addEventListener('keydown', (event) => {
    const modal = document.querySelector('[role="dialog"]');
    const navigation = matchMedia('(max-width:780px)').matches ? document.querySelector('.sidebar.open') : null;
    const root = modal || navigation;
    if (!root) return;
    if (event.key === 'Escape' && !modal && navigation && !navigation.querySelector('.project-menu')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      document.querySelector('.sidebar-backdrop.open')?.click();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = visibleControls(root);
    if (!controls.length) {event.preventDefault();root.focus();return;}
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
      event.preventDefault();last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
      event.preventDefault();first.focus();
    }
  }, true);
})();"""

# ==================== BUILD STYLE 1 ====================
print("Preparing Style 1 JS bundle...")
js_style1 = compiled_js.replace(f"/assets/{giraffe_file}", giraffe_b64)
js_style1 = js_style1.replace(f"/assets/{planning_file}", planning_b64)

html_style1 = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="description" content="UniFlow Style 1: a standalone export of the current frontend, using its original components, styles, assets, and sample data.">
<title>UniFlow | UI Prototype - Style 1</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAzMiAzMiI+PHJlY3Qgd2lkdGg9IjMyIiBoZWlnaHQ9IjMyIiByeD0iOSIgZmlsbD0iIzQzNjFFRSIvPjxjaXJjbGUgY3g9IjE2IiBjeT0iMTYiIHI9IjYiIGZpbGw9IiNGRkZGRkYiLz48L3N2Zz4K">
{comment1}
{license1}
{fonts1}
<style>
{compiled_css}
</style>
{reduced_motion_style}
</head>
<body>
<div id="root"></div>
<noscript>This interactive UniFlow prototype needs JavaScript enabled in your browser.</noscript>
<script>
{js_style1}
</script>
</body>
</html>"""

# ==================== BUILD STYLE 2 ====================
print("Preparing Style 2 JS bundle...")
# In Style 2, replace clayDocSummary and planningList with line icons (kz and Lz)
# and use 1x1 transparent png for illustrations
tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAKey="
js_style2 = compiled_js.replace(f"/assets/{giraffe_file}", tiny_png)
js_style2 = js_style2.replace(f"/assets/{planning_file}", tiny_png)

# In ICON_MAP: clayDocSummary:u3,planningList:d3 -> clayDocSummary:kz,planningList:Lz
js_style2 = re.sub(r"clayDocSummary:\w+,planningList:\w+", "clayDocSummary:kz,planningList:Lz", js_style2)

html_style2 = f"""<!doctype html>
<html lang="en" data-style="editorial">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="description" content="UniFlow Style 2: an editorial interpretation of the UniFlow workspace, with a paper palette, serif typography, and the original interactive workflows.">
<title>UniFlow | UI Prototype - Style 2</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAzMiAzMiI+PHJlY3Qgd2lkdGg9IjMyIiBoZWlnaHQ9IjMyIiByeD0iOSIgZmlsbD0iIzhGMjYzRCIvPjxjaXJjbGUgY3g9IjE2IiBjeT0iMTYiIHI9IjYiIGZpbGw9IiNGRkZGRkYiLz48L3N2Zz4K">
{comment2}
{license2}
{fonts2}
<style>
{compiled_css}
</style>
{editorial_style}
{reduced_motion_style}
</head>
<body>
<div id="root"></div>
<noscript>This interactive UniFlow prototype needs JavaScript enabled in your browser.</noscript>
<script>
{js_style2}
{trap_focus_script}
</script>
</body>
</html>"""

# Save Style 1 and Style 2 to docs/ui-prototype
os.makedirs(DOCS_DIR, exist_ok=True)
dest1_docs = os.path.join(DOCS_DIR, "UI Prototype - Style 1.html")
dest2_docs = os.path.join(DOCS_DIR, "UI Prototype - Style 2.html")

with open(dest1_docs, "w", encoding="utf-8") as f:
    f.write(html_style1)
print(f"Wrote {dest1_docs} ({len(html_style1):,} bytes)")

with open(dest2_docs, "w", encoding="utf-8") as f:
    f.write(html_style2)
print(f"Wrote {dest2_docs} ({len(html_style2):,} bytes)")

# Mirror to prepared_docs/ui-prototype
os.makedirs(PREPARED_DOCS_DIR, exist_ok=True)
dest1_prep = os.path.join(PREPARED_DOCS_DIR, "UI Prototype - Style 1.html")
dest2_prep = os.path.join(PREPARED_DOCS_DIR, "UI Prototype - Style 2.html")

shutil.copyfile(dest1_docs, dest1_prep)
shutil.copyfile(dest2_docs, dest2_prep)
print("Mirrored to prepared_docs/ui-prototype")

# Also copy to root UI Prototype folder
os.makedirs(ROOT_PROTOTYPE_DIR, exist_ok=True)
dest_root1 = os.path.join(ROOT_PROTOTYPE_DIR, "ui-prototype.html")
dest_root2 = os.path.join(ROOT_PROTOTYPE_DIR, "ui-prototype-style2.html")
shutil.copyfile(dest1_docs, dest_root1)
shutil.copyfile(dest2_docs, dest_root2)
print("Copied to root UI Prototype directory")
