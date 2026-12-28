"""The phone preview, as the owner's computer starts it: python3 -m app

The app itself is in web/ and runs on Node. This only starts its preview (README.md, "Phone
preview"), which needs PORT, HOME and PREVIEW_CODE, shows made-up data and listens on 127.0.0.1.
"""
import os
import sys

START = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web", "scripts", "start.ts")


def main():
    # Always the preview: a normal start would use the folder with the real data.
    env = dict(os.environ, PREVIEW="1")
    try:
        # In place of this process, so it stays in the foreground and gets the signals.
        os.execvpe("node", ["node", START], env)
    except FileNotFoundError:
        sys.exit("Not started: Node is not on the PATH. The app needs Node 24.15 or newer.")


if __name__ == "__main__":
    main()
