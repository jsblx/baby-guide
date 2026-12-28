"""Where the information comes from. This is the one list to add to or change.

Every site in ``SITES`` is used, in that order. One that cannot be fetched or
read keeps what it gave the last time. A site is listed only if a program can
fetch it and its terms do not forbid reuse; the others are links only, in
``app/content_data/links.json``.

A site's ``key`` starts the id of every item from it, so never change or reuse
it. A page with a layout that ``readers.py`` does not know needs a new reader.

This file is public. Sections of NHS pages are listed by their headings, because
the NHS licence allows that. No other source's wording may be here: its sections
are listed by a code, the fingerprint of the words, with a short label of ours.

Only chosen sections are used. When the updater says a page has a new one, read
it on the page, then list it as the updater prints it: in ``take`` if it tells a
parent what to do, in ``leave`` if not (warning signs, for example). A code goes
in ``Pick("<label>", "<code>")``, labelled like the others and never with the
page's words. An ``NhsPick`` in ``take`` also needs its ages, in months.

No dates are kept here: the updater notes the day it fetches each page.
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

# Headings below: Information from the NHS website, licensed under the Open
# Government Licence v3.0,
# https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/
#
# Terms: https://www.nhs.uk/our-policies/terms-and-conditions/
# - Section 3.3: the website's content is under that licence, except where stated.
# - Section 3.5: not logos, nor pictures and videos of people. None are copied: a
#   video is only a link to the NHS page it is on.
# - Section 3.6 (a): the words in ``attribution`` and ``licence``, the date form
#   "DDMMYY" (hence %d%m%y), and the links to the page and to the licence.
# - Section 1.4: the website is for people who live in England. ``note`` says so.
# Exceptions: the page "content-not-licensed-for-re-use/" below the terms. It lists
# /best-start-in-life/, which is only linked, and none of the pages used here.
NHS = Site(
    key="nhs",
    name="NHS website",
    pages=(
        NhsPage(
            _NHS + "help-your-baby-learn-to-talk/",
            area="language",
            titled=True,
            take=(
                NhsPick("0 to 6 months", (0, 6), says=0),
                NhsPick("6 to 12 months", (6, 12), says=0),
                NhsPick("12 to 18 months", (12, 18), says=0),
                NhsPick("18 to 24 months", (18, 24), says=0),
                NhsPick("2 to 3 years", (24, 36), says=0),
                NhsPick(
                    "Video: when will my child start talking? (1 to 2-and-a-half years)",
                    (12, 30),
                    says=0,
                    video=True,
                ),
            ),
            leave=(
                NhsPick("Think your child may have a speech or language problem?"),
                NhsPick("How to help your bilingual child"),
            ),
        ),
        NhsPage(
            _NHS + "baby-and-toddler-play-ideas/",
            take=(
                NhsPick("Play ideas at any age > Playing with water", (0, 36), says=1),
                NhsPick("Play ideas at any age > Reading to your baby", (0, 36), says=1),
                NhsPick("Play ideas from 4 months", (4, 36), says=0),
                NhsPick("Play ideas from 18 months > Drawing and painting", (18, 36), says=1),
                NhsPick("Play ideas from 18 months > Sock puppets", (18, 36), says=1),
                NhsPick("Play ideas from 18 months > Walking", (18, 36), says=1),
                NhsPick("Play ideas from 24 months > Dressing up", (24, 36), says=1),
                NhsPick("Play ideas from 30 months > Junk modelling", (30, 36), says=1),
                NhsPick("Video: How can I help my baby learn and develop?", (0, 12), video=True),
            ),
            leave=(
                NhsPick("Ideas to help your child play and learn"),
                NhsPick("Play ideas from 24 months > TV and screen time"),
                NhsPick("Toy safety"),
                NhsPick("Toys for children with special needs"),
            ),
        ),
        NhsPage(
            _NHS + "keep-baby-or-toddler-active/",
            area="movement",
            take=(
                NhsPick("Ways to get your baby moving", (0, 12)),
                NhsPick("Why tummy time is important", (0, 12)),
                NhsPick("Physical activity for toddlers", (12, 36)),
                NhsPick(
                    "Video: how active should my child be? (6 to 30 months)",
                    (6, 30),
                    says=0,
                    video=True,
                ),
            ),
            leave=(
                NhsPick("Baby bouncers, walkers and seats"),
                NhsPick("Enjoy being active together"),
                NhsPick("Activity for young children with a disability"),
                NhsPick("Coping with a very active toddler"),
                NhsPick("Does my child have attention deficit hyperactivity disorder (ADHD)?"),
            ),
        ),
    ),
    attribution="Information from the NHS website, as at {date:%d%m%y}",
    licence="Information from the NHS website is licensed under the Open Government Licence v3.0",
    licence_url="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    note="Written for people who live in England.",
)

_MEDLINEPLUS = "https://medlineplus.gov/"

# Terms: https://medlineplus.gov/about/using/usingcontent/
# - "Content that is not copyrighted" lists the summaries on health topic pages,
#   and gives the words in ``attribution``.
# - "Copyrighted content" lists the encyclopedia. Nothing but the summaries is
#   read: no encyclopedia text, pictures or videos.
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

# CDC (United States) is not listed: www.cdc.gov answers programs with HTTP 403, so
# its terms could not be read. It is only linked, in app/content_data/links.json.
# ``CdcChecklist`` in readers.py was written without sight of its pages: check it
# against them before listing CDC here.

# How codes are made. A code is ``fingerprint(words)`` from readers.py, with the
# words as they are on the page. "Simplified" means that ``_plain`` there was used
# on them first: small letters, straight apostrophes, and one spelling for "your
# baby", "your child" and "your toddler". Each can be checked by making the code
# again from the page. tests/fixtures/hse_codes.json records them all, and a test
# names any that is lost here.

# The heading that starts an age on the milestone pages, and the months in one of
# its units: month, months, year, years.
# Code: the heading, with its number written as "#".
_HSE_AGE_HEADINGS = {
    "f2599e993a08": 1,
    "10cfcbc3196c": 1,
    "33694503f071": 12,
    "2e80577e04b5": 12,
}

# The headings of the milestone lists, and the area each belongs to.
# Code: the heading.
_HSE_AREAS = {
    "524e96a6805b": "movement",
    "f41fe68a6490": "movement",
    "84f4116faaee": "language",
    "836307481051": "social",
    "f874444a9321": "cognitive",
}

# The section of each age that lists warning signs: looked at and never used.
# Code: the heading below the age, as the page has it.
_HSE_WARNING_SIGNS = (
    Pick("warning signs", "8ddec10b6807"),
)

# Whole introductions to a list of milestones.
# Code: the introduction, simplified.
_HSE_INTROS = (
    "aec248ab75c4",
)

# What a sentence about a milestone may be about, besides the child.
# Code: the words before "may", "can" or "will", simplified.
_HSE_SUBJECTS = (
    "d772f69562d9",
    "60271354a551",
    "9743134d9ac6",
    "bb2a008b0322",
)

# Words that may come before an introduction or a sentence about a milestone.
# Code: those words, simplified, with each number written as "#".
# The last two are an age range in years and one in months.
_HSE_OPENINGS = (
    "97bdf9f33c7d",
    "91524d72b3f1",
    "4b281639f16f",
    "70c9133f2a21",
    "65b569c755bc",
    "09d6ac12c081",
)

# How a paragraph starts that only points to another page.
# Code: its first four words, simplified.
_HSE_POINTERS = (
    "1676c58e4e70",
    "132ec35b5ce9",
)


def _hse_milestones(page, expect):
    return HseMilestones(
        f"{_HSE}developmental-milestones/{page}/",
        # The ages (months) the page must have, or it counts as partial.
        expect=expect,
        age_headings=_HSE_AGE_HEADINGS,
        areas=_HSE_AREAS,
        leave=_HSE_WARNING_SIGNS,
        intros=_HSE_INTROS,
        subjects=_HSE_SUBJECTS,
        openings=_HSE_OPENINGS,
        pointers=_HSE_POINTERS,
    )


# Code of a section: its headings, outermost first, joined with " > ", as on the page.

# Talking, 0-12 months: the sections with things to do.
_HSE_TALK_0_12_USED = (
    Pick("talking, 0-12 months, part 1", "632e14902561"),
    Pick("talking, 0-12 months, part 2", "bba0e505631c"),
    Pick("talking, 0-12 months, part 3", "9cc8cea4cb7a"),
    Pick("talking, 0-12 months, part 4", "f1fc2a22e36e"),
    Pick("talking, 0-12 months, part 5", "2e27a96d7942"),
    Pick("talking, 0-12 months, part 6", "50c9694ff4fe"),
    Pick("talking, 0-12 months, part 7", "6b45977679fe"),
    Pick("talking, 0-12 months, part 8", "6a776ce1629f"),
    Pick("talking, 0-12 months, part 9", "76a553f62372"),
)

# The same page: looked at and not used.
_HSE_TALK_0_12_LEFT = (
    Pick("talking, 0-12 months, aside 1", "1f3c2af29f9d"),
)

# Talking, 12-24 months: the sections with things to do.
_HSE_TALK_12_24_USED = (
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
)

# The same page: looked at and not used.
_HSE_TALK_12_24_LEFT = (
    Pick("talking, 12-24 months, aside 1", "1f3c2af29f9d"),
)

# Talking, 24-60 months: the sections with things to do.
_HSE_TALK_24_60_USED = (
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
)

# The same page: looked at and not used.
_HSE_TALK_24_60_LEFT = (
    Pick("talking, 24-60 months, aside 1", "1f3c2af29f9d"),
    Pick("talking, 24-60 months, aside 2", "a99c43277e8e"),
)

# Social, 0-12 months: the sections with things to do.
_HSE_SOCIAL_0_12_USED = (
    Pick("social, 0-12 months, part 1", "1961afbf5d07", (0, 2)),
    Pick("social, 0-12 months, part 2", "5f6721a34358", (3, 6)),
    Pick("social, 0-12 months, part 3", "f794cdc853e2", (6, 12)),
    Pick("social, 0-12 months, part 4", "09a7b6b08b93", (6, 12)),
    Pick("social, 0-12 months, part 5", "e10cd1211cef", (6, 12)),
)

# The same page: looked at and not used.
_HSE_SOCIAL_0_12_LEFT = (
    Pick("social, 0-12 months, aside 1", "2e5ba8049aac"),
)

# Social, 12-24 months: the sections with things to do.
_HSE_SOCIAL_12_24_USED = (
    Pick("social, 12-24 months, part 1", "9886343d3292"),
)

# Social, 24-60 months: the sections with things to do.
_HSE_SOCIAL_24_60_USED = (
    Pick("social, 24-60 months, part 1", "63e8f7e263aa"),
    Pick("social, 24-60 months, part 2", "2f90dde0ca43", (36, 60)),
    Pick("social, 24-60 months, part 3", "cf6cad0be47f"),
    Pick("social, 24-60 months, part 4", "6a3299d544f2"),
    Pick("social, 24-60 months, part 5", "cc716fb2a04c"),
)

# The same page: looked at and not used.
_HSE_SOCIAL_24_60_LEFT = (
    Pick("social, 24-60 months, aside 1", "4f159aedd568"),
    Pick("social, 24-60 months, aside 2", "fd4ff87758a4"),
)


# Terms: https://www2.hse.ie/disclaimer/, linked from the foot of each page used.
# It neither allows nor forbids reuse and asks for no particular credit; no other
# reuse terms were found on the site. So the name, page and fetch day are shown,
# and what is fetched stays in the local data folder.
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
            take=_HSE_TALK_0_12_USED,
            leave=_HSE_TALK_0_12_LEFT,
        ),
        HseActivities(
            _HSE_TALK + "12-24-months/",
            ages=(12, 24),
            area="language",
            take=_HSE_TALK_12_24_USED,
            leave=_HSE_TALK_12_24_LEFT,
        ),
        HseActivities(
            _HSE_TALK + "communication-development-2-5-years/",
            ages=(24, 60),
            area="language",
            take=_HSE_TALK_24_60_USED,
            leave=_HSE_TALK_24_60_LEFT,
        ),
        HseActivities(
            _HSE_SOCIAL + "support-your-childs-development-from-0-to-12-months/",
            ages=(0, 12),
            area="social",
            take=_HSE_SOCIAL_0_12_USED,
            leave=_HSE_SOCIAL_0_12_LEFT,
        ),
        HseActivities(
            _HSE_SOCIAL + "support-your-childs-development-from-1-to-2-years/",
            ages=(12, 24),
            area="social",
            take=_HSE_SOCIAL_12_24_USED,
        ),
        HseActivities(
            _HSE_SOCIAL + "support-your-childs-development-from-2-to-5-years/",
            ages=(24, 60),
            area="social",
            take=_HSE_SOCIAL_24_60_USED,
            leave=_HSE_SOCIAL_24_60_LEFT,
        ),
    ),
)

SITES = (NHS, MEDLINEPLUS, HSE)
