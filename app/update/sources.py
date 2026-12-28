"""Where the information comes from. This is the one list to add to or change.

Sites are tried in this order. A later one is used only if the earlier ones
cannot be, and never replaces content already fetched from an earlier one.

A site's ``key`` starts the id of every item from it, so never change or reuse
it. A page with a layout that ``readers.py`` does not know needs a new reader.

This file is public: it holds addresses, our own short labels and codes, never
wording of a source. A code is the fingerprint of a section's name. Only chosen
sections are used. When the updater says a page has a new one, read it on the
page, then add ``Pick("<label>", "<its code>")`` to ``take`` if it tells a
parent what to do, or to ``leave`` if not (warning signs, for example). Label it
like the others, never with the page's words.
"""

from dataclasses import dataclass
from typing import Tuple

from app.update.readers import CdcChecklist, HseActivities, HseMilestones, Pick


@dataclass(frozen=True)
class Site:
    key: str
    name: str
    pages: Tuple


_CDC = "https://www.cdc.gov/act-early/milestones/"
_HSE = "https://www2.hse.ie/babies-children/checks-milestones/"
_HSE_TALK = _HSE + "communication-development/"
_HSE_SOCIAL = _HSE + "social-emotional-behavioural/support-your-childs-development-"

# Guesses at what the tips section is called: CDC's pages have not been seen.
_CDC_TIPS = tuple(
    Pick(f"tips guess {number}", code)
    for number, code in enumerate(
        (
            "e321f4a4909d",
            "68a5bfcdc7e4",
            "d193a544ad12",
            "8cb077eafe30",
            "5ab6a46fa292",
            "05b88398e7d9",
            "852a71b1736b",
            "c31fb6190dff",
            "bce0c25103af",
            "79f8f31d83f0",
        ),
        1,
    )
)

CDC = Site(
    key="cdc",
    name="CDC, Learn the Signs. Act Early. (United States)",
    # (page, the age it describes, last month its activities are shown for)
    pages=tuple(
        CdcChecklist(f"{_CDC}{page}.html", age=age, until=until, tips=_CDC_TIPS)
        for page, age, until in (
            ("2-months", 2, 3),
            ("4-months", 4, 5),
            ("6-months", 6, 8),
            ("9-months", 9, 11),
            ("1-year", 12, 14),
            ("15-months", 15, 17),
            ("18-months", 18, 23),
            ("2-years", 24, 29),
            ("30-months", 30, 35),
            ("3-years", 36, 47),
            ("4-years", 48, 59),
            ("5-years", 60, 71),
        )
    ),
)

# The forms of the heading that starts an age on the milestone pages, its number
# written as "#", and the months in one of its units.
_HSE_AGE_HEADINGS = {
    "f2599e993a08": 1,
    "10cfcbc3196c": 1,
    "33694503f071": 12,
    "2e80577e04b5": 12,
}
# The headings of the milestone lists, and the area each belongs to.
_HSE_AREAS = {
    "524e96a6805b": "movement",
    "f41fe68a6490": "movement",
    "84f4116faaee": "language",
    "836307481051": "social",
    "f874444a9321": "cognitive",
}


def _hse_milestones(page, expect):
    return HseMilestones(
        f"{_HSE}developmental-milestones/{page}/",
        # The ages (months) the page must have, or it counts as partial.
        expect=expect,
        age_headings=_HSE_AGE_HEADINGS,
        areas=_HSE_AREAS,
        leave=(Pick("warning signs", "8ddec10b6807"),),
        # Other ways these pages open milestones, and point to another page.
        intros=("aec248ab75c4",),
        subjects=("d772f69562d9", "60271354a551", "9743134d9ac6", "bb2a008b0322"),
        openings=("97bdf9f33c7d", "91524d72b3f1", "4b281639f16f", "70c9133f2a21", "09d6ac12c081", "65b569c755bc"),
        pointers=("1676c58e4e70", "132ec35b5ce9"),
    )


HSE = Site(
    key="hse",
    name="HSE, Health Service Executive (Ireland)",
    pages=(
        _hse_milestones("0-6-months", expect=(1, 2, 3, 4, 5, 6)),
        _hse_milestones("7-12-months", expect=(7, 8, 9, 10, 11, 12)),
        _hse_milestones("1-2-years", expect=(14, 16, 20, 24)),
        _hse_milestones("3-5-years", expect=(36, 48, 60)),
        HseActivities(
            _HSE_TALK + "0-12-months/",
            ages=(0, 12),
            area="language",
            take=(
                Pick("talking, 0-12 months, part 1", "632e14902561"),
                Pick("talking, 0-12 months, part 2", "bba0e505631c"),
                Pick("talking, 0-12 months, part 3", "9cc8cea4cb7a"),
                Pick("talking, 0-12 months, part 4", "f1fc2a22e36e"),
                Pick("talking, 0-12 months, part 5", "2e27a96d7942"),
                Pick("talking, 0-12 months, part 6", "50c9694ff4fe"),
                Pick("talking, 0-12 months, part 7", "6b45977679fe"),
                Pick("talking, 0-12 months, part 8", "6a776ce1629f"),
                Pick("talking, 0-12 months, part 9", "76a553f62372"),
            ),
            leave=(
                Pick("talking, 0-12 months, aside 1", "1f3c2af29f9d"),
            ),
        ),
        HseActivities(
            _HSE_TALK + "12-24-months/",
            ages=(12, 24),
            area="language",
            take=(
                Pick("talking, 12-24 months, part 1", "9a0f65f6e18f"),
                Pick("talking, 12-24 months, part 2", "ea2b69580981"),
                Pick("talking, 12-24 months, part 3", "b9e86bc273e1"),
                Pick("talking, 12-24 months, part 4", "ca239edec3c1"),
                Pick("talking, 12-24 months, part 5", "eab0f73a4b3c"),
                Pick("talking, 12-24 months, part 6", "b3d16d68ece1"),
                Pick("talking, 12-24 months, part 7", "fd17eff369cd"),
                Pick("talking, 12-24 months, part 8", "45c935eae1d5"),
                Pick("talking, 12-24 months, part 9", "477ff7a5b6ee"),
                Pick("talking, 12-24 months, part 10", "161089b0c3f3"),
                Pick("talking, 12-24 months, part 11", "5ecbd6d363a9"),
                Pick("talking, 12-24 months, part 12", "de158824222d"),
                Pick("talking, 12-24 months, part 13", "bc8c9619bcc1"),
                Pick("talking, 12-24 months, part 14", "258b028166a2"),
                Pick("talking, 12-24 months, part 15", "375fa2856678"),
                Pick("talking, 12-24 months, part 16", "07798b29d21e"),
                Pick("talking, 12-24 months, part 17", "007bf6ef9324"),
                Pick("talking, 12-24 months, part 18", "44998ab2b0e4"),
                Pick("talking, 12-24 months, part 19", "6a776ce1629f"),
                Pick("talking, 12-24 months, part 20", "76a553f62372"),
                Pick("talking, 12-24 months, part 21", "c20d07ba6bac"),
                Pick("talking, 12-24 months, part 22", "04eb1c0b99de"),
            ),
            leave=(
                Pick("talking, 12-24 months, aside 1", "1f3c2af29f9d"),
            ),
        ),
        HseActivities(
            _HSE_TALK + "communication-development-2-5-years/",
            ages=(24, 60),
            area="language",
            take=(
                Pick("talking, 24-60 months, part 1", "07c33ebc02e4"),
                Pick("talking, 24-60 months, part 2", "124069f2f316"),
                Pick("talking, 24-60 months, part 3", "bc8c9619bcc1"),
                Pick("talking, 24-60 months, part 4", "b8de5d2f0534"),
                Pick("talking, 24-60 months, part 5", "34099ba4a164"),
                Pick("talking, 24-60 months, part 6", "bb02b767b570"),
                Pick("talking, 24-60 months, part 7", "1b3c6a53dde9"),
                Pick("talking, 24-60 months, part 8", "5657969f1aca"),
                Pick("talking, 24-60 months, part 9", "5b3c46f141b7"),
                Pick("talking, 24-60 months, part 10", "944bc488b9f1"),
                Pick("talking, 24-60 months, part 11", "f0c0657d8328"),
                Pick("talking, 24-60 months, part 12", "638cc960611c"),
                Pick("talking, 24-60 months, part 13", "7d5dae4bef96"),
                Pick("talking, 24-60 months, part 14", "8d5a85cd4721"),
                Pick("talking, 24-60 months, part 15", "25084e4d8681"),
                Pick("talking, 24-60 months, part 16", "2fb0e872a3e9"),
                Pick("talking, 24-60 months, part 17", "4b119543419c"),
                Pick("talking, 24-60 months, part 18", "ef905cc4fb9c"),
                Pick("talking, 24-60 months, part 19", "c20d07ba6bac"),
                Pick("talking, 24-60 months, part 20", "beefddd0b083"),
                Pick("talking, 24-60 months, part 21", "4186411c51dc"),
                Pick("talking, 24-60 months, part 22", "76a553f62372"),
            ),
            leave=(
                Pick("talking, 24-60 months, aside 1", "1f3c2af29f9d"),
                Pick("talking, 24-60 months, aside 2", "a99c43277e8e"),
            ),
        ),
        HseActivities(
            _HSE_SOCIAL + "from-0-to-12-months/",
            ages=(0, 12),
            area="social",
            take=(
                Pick("social, 0-12 months, part 1", "1961afbf5d07", (0, 2)),
                Pick("social, 0-12 months, part 2", "5f6721a34358", (3, 6)),
                Pick("social, 0-12 months, part 3", "f794cdc853e2", (6, 12)),
                Pick("social, 0-12 months, part 4", "09a7b6b08b93", (6, 12)),
                Pick("social, 0-12 months, part 5", "e10cd1211cef", (6, 12)),
            ),
            leave=(
                Pick("social, 0-12 months, aside 1", "2e5ba8049aac"),
            ),
        ),
        HseActivities(
            _HSE_SOCIAL + "from-1-to-2-years/",
            ages=(12, 24),
            area="social",
            take=(
                Pick("social, 12-24 months, part 1", "9886343d3292"),
            ),
        ),
        HseActivities(
            _HSE_SOCIAL + "from-2-to-5-years/",
            ages=(24, 60),
            area="social",
            take=(
                Pick("social, 24-60 months, part 1", "63e8f7e263aa"),
                Pick("social, 24-60 months, part 2", "2f90dde0ca43", (36, 60)),
                Pick("social, 24-60 months, part 3", "cf6cad0be47f"),
                Pick("social, 24-60 months, part 4", "6a3299d544f2"),
                Pick("social, 24-60 months, part 5", "cc716fb2a04c"),
            ),
            leave=(
                Pick("social, 24-60 months, aside 1", "4f159aedd568"),
                Pick("social, 24-60 months, aside 2", "fd4ff87758a4"),
            ),
        ),
    ),
)

SITES = (CDC, HSE)
