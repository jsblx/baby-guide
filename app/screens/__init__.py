"""The screens. Each sub-package is one screen and is found automatically.

    app/screens/<name>/
        __init__.py     SCREEN = Screen(title=..., order=...), then its routes
        template.html   its main template (add more beside it as needed)
        static/         styles.css and script.js are linked automatically;
                        other files are served at /static/<name>/...
        icon.svg        bottom-bar icon (screens in the bar only)
        migrations/     optional numbered SQL files (see app/db.py)

A route::

    @SCREEN.get()                    # GET /<name>
    def show(request):
        return request.page(heading="...")

    @SCREEN.post("/items/{id}")      # POST /<name>/items/7
    def change(request):
        request.db.execute(...)      # committed when the handler returns
        return redirect("/<name>")

Call ``request.cite(item.source)`` for everything from a source that a page
shows: the page lists those sources at its end.

See app/web.py for everything ``request`` offers. Put a screen's tests in its
own file, tests/test_<name>.py.
"""

import importlib
import pkgutil
from pathlib import Path


def discover(package=None):
    """Import every screen package and return their screens in bar order."""
    package = package or importlib.import_module(__name__)
    found = []
    for info in pkgutil.iter_modules(package.__path__):
        if not info.ispkg:
            continue
        module = importlib.import_module(f"{package.__name__}.{info.name}")
        screen = module.SCREEN
        screen.slug = info.name
        screen.directory = Path(module.__file__).resolve().parent
        found.append(screen)
    return sorted(found, key=lambda screen: (screen.order, screen.slug))
