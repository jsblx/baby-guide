"""Where the information comes from. This is the one list to add to or change.

Every site in ``SITES`` is used, in that order. One that cannot be fetched or
read keeps what it gave the last time. A site is listed only if a program can
fetch it and its terms do not forbid reuse; the others are links only, in
``app/content_data/links.json``.

A site's ``key`` starts the id of every item from it, so never change or reuse
it. A page with a layout that ``readers.py`` does not know needs a new reader.

This file is public: it holds addresses, our own short labels and codes, the
words a source's terms require, and never wording of a page. A code is the
fingerprint of a section's name. Only chosen sections are used. When the updater
says a page has a new one, read it on the page, then add
``Pick("<label>", "<its code>")`` (``NhsPick`` for the NHS) to ``take`` if it
tells a parent what to do, or ``Pick`` to ``leave`` if not (warning signs, for
example). Label it like the others, never with the page's words.
"""

from dataclasses import dataclass
from typing import Tuple

from app.update.readers import (
    HseActivities,
    HseMilestones,
    MedlineSummary,
    NhsPage,
    NhsPick,
    Pick,
)


@dataclass(frozen=True)
class Site:
    key: str
    name: str
    pages: Tuple
    # What the terms require beside each item; "{date:...}" is the day fetched.
    attribution: str = ""
    licence: str = ""
    licence_url: str = ""
    note: str = ""


_NHS = "https://www.nhs.uk/baby/babys-development/play-and-learning/"

# Terms: https://www.nhs.uk/our-policies/terms-and-conditions/ (read 2026-12-28).
# Section 3.6 asks for the words in ``attribution`` and ``licence`` below. It
# writes the date as "DDMMYY", hence %d%m%y. ``note`` is our wording of the
# terms' statement that the site is for people who live in England.
# No NHS logos, pictures or videos are copied. Pages under /best-start-in-life/
# are not covered by these terms, so none is used here. That exception is listed
# on the terms' page "content-not-licensed-for-re-use".
NHS = Site(
    key="nhs",
    name="NHS website",
    pages=(
        NhsPage(
            _NHS + "help-your-baby-learn-to-talk/",
            area="language",
            titled=True,
            take=(
                NhsPick("nhs talking, part 1", "292b490a8951", (0, 6), says=0),
                NhsPick("nhs talking, part 2", "d639af7bc5bf", (6, 12), says=0),
                NhsPick("nhs talking, part 3", "964fbd0ef45c", (12, 18), says=0),
                NhsPick("nhs talking, part 4", "c38f917e8e31", (18, 24), says=0),
                NhsPick("nhs talking, part 5", "e98cb6622647", (24, 36), says=0),
                NhsPick("nhs talking, part 6", "aef535af47e8", (12, 30), says=0),
            ),
            leave=(
                Pick("nhs talking, aside 1", "73f6b677a061"),
                Pick("nhs talking, aside 2", "ceb45fdd9391"),
            ),
        ),
        NhsPage(
            _NHS + "baby-and-toddler-play-ideas/",
            take=(
                NhsPick("nhs play, part 1", "a8ecc9dc2b3e", (0, 36), says=1),
                NhsPick("nhs play, part 2", "bf717c811ac0", (0, 36), says=1),
                NhsPick("nhs play, part 3", "915b511b91ca", (4, 36), says=0),
                NhsPick("nhs play, part 4", "859d11b2ddf8", (18, 36), says=1),
                NhsPick("nhs play, part 5", "9ba0e6ec7aff", (18, 36), says=1),
                NhsPick("nhs play, part 6", "31d4d1dc5a7c", (18, 36), says=1),
                NhsPick("nhs play, part 7", "f97be6f8f8cd", (24, 36), says=1),
                NhsPick("nhs play, part 8", "677137c9c8b5", (30, 36), says=1),
                NhsPick("nhs play, part 9", "fe7fcde08ffa", (0, 12)),
            ),
            leave=(
                Pick("nhs play, aside 1", "3510f770160b"),
                Pick("nhs play, aside 2", "3915ba27ef92"),
                Pick("nhs play, aside 3", "3651cc5bce4d"),
                Pick("nhs play, aside 4", "c5ee467ab5ff"),
            ),
        ),
        NhsPage(
            _NHS + "keep-baby-or-toddler-active/",
            area="movement",
            take=(
                NhsPick("nhs active, part 1", "244b42e9f999", (0, 12)),
                NhsPick("nhs active, part 2", "ef99c32677bc", (0, 12)),
                NhsPick("nhs active, part 3", "b9dd6fb11852", (12, 36)),
                NhsPick("nhs active, part 4", "8685b9afbcf0", (6, 30), says=0),
            ),
            leave=(
                Pick("nhs active, aside 1", "8feeee472bb3"),
                Pick("nhs active, aside 2", "ebca0fd6c4ca"),
                Pick("nhs active, aside 3", "c59d62728c51"),
                Pick("nhs active, aside 4", "fad8b37a0d03"),
                Pick("nhs active, aside 5", "0a79e7f700f1"),
            ),
        ),
    ),
    attribution="Information from the NHS website, as at {date:%d%m%y}",
    licence="Information from the NHS website is licensed under the Open Government Licence v3.0",
    licence_url="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    note="Written for people who live in England.",
)

_MEDLINEPLUS = "https://medlineplus.gov/"

# Terms: https://medlineplus.gov/about/using/usingcontent/ (read 2026-12-28).
# They list the summaries on health topic pages as public domain and give the
# words in ``attribution``. Only those summaries are taken here: nothing from the
# encyclopedia (which is copyrighted), and no pictures or videos.
MEDLINEPLUS = Site(
    key="medlineplus",
    name="MedlinePlus, National Library of Medicine",
    pages=(
        MedlineSummary(_MEDLINEPLUS + "infantandnewborndevelopment.html", ages=(0, 12)),
        MedlineSummary(_MEDLINEPLUS + "toddlerdevelopment.html", ages=(12, 36)),
    ),
    attribution="Source: MedlinePlus, National Library of Medicine",
)


_HSE = "https://www2.hse.ie/babies-children/checks-milestones/"
_HSE_TALK = _HSE + "communication-development/"
_HSE_SOCIAL = _HSE + "social-emotional-behavioural/"

# CDC (United States) is not listed: it refused automated access on 2026-12-28
# and its terms have not been read, so it is only linked, in
# app/content_data/links.json. ``CdcChecklist`` in readers.py was written without
# sight of its pages: check it against them before listing CDC here.

# The heading that starts an age on the milestone pages, in its four forms
# (month, months, year, years; the number is written as "#" before the code is
# made), and the months in one of its units. On 2026-12-28 no page used the
# form for a single year.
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
        # Wording besides the usual, as ``HseMilestones`` explains: whole
        # introductions, other subjects of a sentence, words that may come before
        # either, and the first words of a paragraph that only points elsewhere.
        intros=("aec248ab75c4",),
        subjects=("d772f69562d9", "60271354a551", "9743134d9ac6", "bb2a008b0322"),
        openings=(
            "97bdf9f33c7d",
            "91524d72b3f1",
            "4b281639f16f",
            "70c9133f2a21",
            # An age range, in years and in months. On 2026-12-28 no page used the
            # one in months; it is kept for when a page does.
            "65b569c755bc",
            "09d6ac12c081",
        ),
        pointers=("1676c58e4e70", "132ec35b5ce9"),
    )


# No reuse terms were found. The disclaimer these pages link to,
# https://www2.hse.ie/disclaimer/ (read 2026-12-28), neither allows nor forbids
# reuse. So what is fetched stays in the local data folder.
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
            _HSE_SOCIAL + "support-your-childs-development-from-0-to-12-months/",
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
            _HSE_SOCIAL + "support-your-childs-development-from-1-to-2-years/",
            ages=(12, 24),
            area="social",
            take=(
                Pick("social, 12-24 months, part 1", "9886343d3292"),
            ),
        ),
        HseActivities(
            _HSE_SOCIAL + "support-your-childs-development-from-2-to-5-years/",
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

SITES = (NHS, MEDLINEPLUS, HSE)
