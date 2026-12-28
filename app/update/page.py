"""A small HTML tree, enough for reading the text of a page."""

from html.parser import HTMLParser

VOID = frozenset("area base br col embed hr img input link meta source track wbr".split())
UNSEEN = frozenset(("script", "style", "svg", "template", "noscript"))


class Node:
    def __init__(self, tag, attrs=(), parent=None):
        self.tag = tag
        self.attrs = dict(attrs)
        self.parent = parent
        self.children = []  # Nodes and strings, in page order

    @property
    def classes(self):
        return (self.attrs.get("class") or "").split()

    def text(self):
        return " ".join("".join(self._strings()).split())

    def _strings(self):
        for child in self.children:
            if isinstance(child, str):
                yield child
            elif child.tag not in UNSEEN:
                if child.tag in ("br", "p", "li"):
                    yield " "
                yield from child._strings()

    def walk(self):
        """Every element below this one, in page order."""
        for child in self.children:
            if isinstance(child, Node):
                yield child
                yield from child.walk()

    def find(self, match):
        return next((node for node in self.walk() if match(node)), None)


class _Builder(HTMLParser):
    def __init__(self):
        super().__init__()
        self.root = self.current = Node("")

    def handle_starttag(self, tag, attrs):
        if tag in ("li", "p"):
            self._close_open(tag)
        node = Node(tag, attrs, self.current)
        self.current.children.append(node)
        if tag not in VOID:
            self.current = node

    def handle_startendtag(self, tag, attrs):
        self.current.children.append(Node(tag, attrs, self.current))

    def _close_open(self, tag):
        """A new ``li`` or ``p`` ends an unclosed one."""
        node = self.current
        while node.parent and node.tag not in ("ul", "ol", "div", "section"):
            if node.tag == tag:
                self.current = node.parent
                return
            node = node.parent

    def handle_endtag(self, tag):
        node = self.current
        while node.parent:
            if node.tag == tag:
                self.current = node.parent
                return
            node = node.parent

    def handle_data(self, data):
        self.current.children.append(data)


def parse(text):
    builder = _Builder()
    builder.feed(text)
    builder.close()
    return builder.root
