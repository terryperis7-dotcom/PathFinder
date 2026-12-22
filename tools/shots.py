#!/usr/bin/env python3
"""Screenshots for the preview folder, from a local copy of the site.

    (cd pathfinder && python3 -m http.server 8123 &)
    pip install playwright && python3 -m playwright install chromium
    python3 tools/shots.py [outdir]

The demo session is written into localStorage before the page runs, the way the
rest of the demo does, so nothing here needs a database.
"""
import asyncio, json, pathlib, sys, time
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/home/user/previews")
BASE = "http://127.0.0.1:8123"

STUDENT = {"id": "demo-stu", "name": "Wanjiku Muthoni", "email": "student@demo.pathfinder.ke",
           "role": "student", "county": "Nakuru", "demo": True}
TUTOR = {"id": "demo-tut", "name": "Brian Otieno", "email": "tutor@demo.pathfinder.ke",
         "role": "tutor", "tutorId": "t1", "demo": True}
ADMIN = {"id": "demo-adm", "name": "Terry P.", "email": "admin@demo.pathfinder.ke", "role": "admin", "demo": True}
GRADES = {"English": "B+", "Kiswahili": "B", "Mathematics": "B", "Biology": "B+", "Physics": "B",
          "Chemistry": "B-", "Business": "A-", "Geography": "B", "History": "B-", "Agriculture": "C+",
          "Computer Studies": "B+", "CRE": "A-"}
# "now" is when the shots are taken, not a frozen afternoon in 2023: the day
# dividers, the list timestamps and every "yesterday" have to be true on the day
# the picture is looked at, or the demo reads as an archive.
NOW = int(time.time()) * 1000
# two conversations with real messages in them, so the list and the bubbles have
# something to show: one with the next session on the table, one just talking
CHATS = {
    "bookings": [
        {"id": 7701, "tutorId": "t1", "subject": "Physics", "slot": "Wed · 4:00–6:00 PM", "mode": "Online",
         "status": "Confirmed", "minutes": 60, "learner": "Wanjiku Muthoni", "mine": True, "ts": NOW - 86400000},
        {"id": 7702, "tutorId": "t2", "subject": "Mathematics", "slot": "Sat · 9:00–11:00 AM", "mode": "Online",
         "status": "Requested", "minutes": 45, "learner": "Wanjiku Muthoni", "mine": True, "ts": NOW - 172800000},
    ],
    "msgs": {
        "7701": [
            {"from": "tutor", "text": "Karibu! We start with electricity — bring your notes from last term.",
             "ts": NOW - 90000000},
            {"from": "me", "text": "Thank you. I have the paper 2 questions here.", "ts": NOW - 89000000, "read": True},
            {"from": "tutor", "text": "Perfect. Try questions 4 to 7 before we meet and we will mark them together.",
             "ts": NOW - 80000000},
        ],
        "7702": [
            {"from": "me", "text": "Hello, could we focus on indices and logarithms?", "ts": NOW - 160000000,
             "read": True},
            {"from": "tutor", "text": "Yes — Saturday morning works. Send the request and I will confirm the length.",
             "ts": NOW - 150000000},
        ],
    },
}

# the same two conversations seen from the tutor's side
CHAT_TUTOR = {
    "bookings": [
        {"id": 7701, "tutorId": "t1", "subject": "Physics", "slot": "Wed · 4:00–6:00 PM", "mode": "Online",
         "status": "Confirmed", "minutes": 60, "learner": "Wanjiku Muthoni", "ts": NOW - 86400000},
        {"id": 7703, "tutorId": "t1", "subject": "Physics", "slot": "Mon · 5:00–6:00 PM", "mode": "Online",
         "status": "Requested", "minutes": 60, "learner": "Kevin Otieno", "ts": NOW - 3600000},
    ],
    "msgs": {
        "7701": [
            {"from": "me", "text": "Karibu! We start with electricity — bring your notes from last term.",
             "ts": NOW - 90000000, "read": True},
            {"from": "tutor", "text": "Thank you. I have the paper 2 questions here.", "ts": NOW - 89000000},
        ],
        "7703": [
            {"from": "tutor", "text": "Good afternoon sir, are you free on Monday for physics paper 2?", "ts": NOW - 3000000},
        ],
    },
}

LESSON = {"bookings": [{"id": 1042, "subject": "Mathematics", "slot": "Sat · 9:00–11:00", "minutes": 60,
                        "learner": "Wanjiku Muthoni"}], "tutorApp": {"rate": 450}}


async def seed(page, session, state=None):
    st = {"grades": GRADES, "locale": "en"}
    st.update(state or {})
    js = "localStorage.setItem('pf-session-v1', %s); localStorage.setItem('pf-state-v1', %s);" % (
        json.dumps(json.dumps(session)), json.dumps(json.dumps(st)))
    await page.add_init_script(js)


async def shot(page, url, name, theme=None, w=1440, h=900, wait=900, hover=None, scroll=None):
    await page.set_viewport_size({"width": w, "height": h})
    await page.goto(BASE + url, wait_until="load")
    if theme:
        await page.evaluate("t => document.documentElement.setAttribute('data-theme', t)", theme)
    if scroll:
        await page.evaluate("s => { const e = document.querySelector(s); if (e) e.scrollIntoView({block: 'center'}); }", scroll)
    await page.wait_for_timeout(wait)
    if hover:
        await page.hover(hover)
        await page.wait_for_timeout(450)
    await page.screenshot(path=str(OUT / name))
    print("shot", name)


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--force-color-profile=srgb"])
        ctx = await b.new_context(device_scale_factor=2)

        stu = await ctx.new_page()
        await seed(stu, STUDENT, CHATS)
        await shot(stu, "/student/messages.html", "01-student-messages-light.png")
        await shot(stu, "/student/messages.html", "02-student-messages-dark.png", theme="dark")
        # one conversation open: the bubbles, the day divider, the composer
        await stu.set_viewport_size({"width": 1440, "height": 900})
        await stu.goto(BASE + "/student/messages.html", wait_until="load")
        await stu.wait_for_timeout(900)
        await stu.click(".ms-row")
        await stu.wait_for_timeout(700)
        await stu.screenshot(path=str(OUT / "38-messages-thread.png"))
        print("shot 38-messages-thread.png")
        await stu.evaluate("t => document.documentElement.setAttribute('data-theme', t)", "dark")
        await stu.wait_for_timeout(500)
        await stu.screenshot(path=str(OUT / "39-messages-thread-dark.png"))
        print("shot 39-messages-thread-dark.png")
        await stu.evaluate("t => document.documentElement.setAttribute('data-theme', t)", "light")
        await shot(stu, "/student/messages.html", "05-student-messages-phone.png", w=390, h=844)
        await shot(stu, "/student/messages.html", "06-student-messages-phone-dark.png", theme="dark", w=390, h=844)
        await shot(stu, "/student/sessions.html", "07-sessions-light.png")
        await shot(stu, "/student/sessions.html", "08-sessions-dark.png", theme="dark")
        await shot(stu, "/student/sessions.html", "10-sessions-phone-light.png", w=390, h=844)
        await shot(stu, "/student/dashboard.html", "18-dashboard-dark.png", theme="dark")
        await shot(stu, "/student/institutions.html", "15-institutions-light.png", wait=1100)
        await shot(stu, "/student/institutions.html", "16-institutions-dark.png", theme="dark", wait=1100)
        await shot(stu, "/student/institutions.html", "17-institutions-hover.png", wait=1100,
                   hover=".inst-card:nth-of-type(2)")
        await shot(stu, "/student/institutions.html", "19-institutions-phone.png", w=390, h=844, wait=1100)

        tut = await ctx.new_page()
        await seed(tut, TUTOR, CHAT_TUTOR)
        # the verification record: four checks, a document for each if you want,
        # and the copy of what you sent back in your own hands
        await shot(tut, "/tutor/profile.html", "27-tutor-verification.png", wait=900)
        await shot(tut, "/tutor/messages.html", "03-tutor-messages-light.png")
        await shot(tut, "/tutor/messages.html", "04-tutor-messages-dark.png", theme="dark")
        await shot(tut, "/tutor/sessions.html", "09-tutor-sessions-light.png")

        # ---------- the receipt ----------
        # a session that has been paid for: "Open the receipt" has to open a
        # document, not the lesson room
        # the session ran yesterday evening, so the receipt is dated the way a
        # receipt for yesterday is dated — and its code carries the same day
        paid_at = NOW - 86400000
        code = "DEMO" + time.strftime("%y%m%d", time.localtime(paid_at / 1000)) + "QK7T"
        PAID = {"bookings": [{"id": 8891, "tutorId": "t1", "subject": "Physics", "slot": "Wed · 4:00–6:00 PM",
                              "mode": "Online", "status": "Paid", "minutes": 60, "learner": "Amina W.",
                              "mine": True, "ts": paid_at - 3600000,
                              "startedAt": paid_at - 3600000, "endedAt": paid_at - 2400000,
                              "receipt": code, "paidAt": paid_at}],
                "payments": [{"id": "pay-1", "bookingId": 8891, "subject": "Physics", "learner": "Amina W.",
                              "tutor": "Brian Otieno", "amount": 450, "masked": "2547•••678",
                              "status": "success", "mode": "demo", "receipt": code,
                              "minutes": 60, "ts": paid_at}]}
        pay = await ctx.new_page()
        await seed(pay, STUDENT, PAID)
        await pay.set_viewport_size({"width": 1440, "height": 900})
        await pay.goto(BASE + "/student/sessions.html", wait_until="load")
        await pay.wait_for_timeout(1000)
        await pay.click("[data-receipt]")
        await pay.wait_for_timeout(700)
        await pay.screenshot(path=str(OUT / "34-receipt.png"))
        print("shot 34-receipt.png")
        await pay.evaluate("t => document.documentElement.setAttribute('data-theme', t)", "dark")
        await pay.wait_for_timeout(500)
        await pay.screenshot(path=str(OUT / "35-receipt-dark.png"))
        print("shot 35-receipt-dark.png")

        adm = await ctx.new_page()
        await seed(adm, ADMIN)
        await shot(adm, "/admin/users.html", "20-admin-users-light.png", wait=1300, scroll="#adBox tbody")
        await shot(adm, "/admin/users.html", "21-admin-users-dark.png", theme="dark", wait=1300, scroll="#adBox tbody")

        # ---------- verification, end to end ----------
        # a tutor with no row in the demo directory attaches a PDF and the
        # reviewer opens it: the two halves of "uploading does nothing" and
        # "it will not open for review"
        NEWTUT = {"id": "u-faith-1", "name": "Faith Wanjiku", "email": "faith@example.ke",
                  "role": "tutor", "demo": True}
        # a tutor whose setup is finished, so the workspace (not the setup flow) answers
        SETUP_DONE = {"onboarding": {"u-faith-1": {"completed": True, "step": 4,
                                                   "docsRead": ["rules", "data", "guardians", "conduct"],
                                                   "signed": {"name": "Faith Wanjiku", "at": NOW - 86400000},
                                                   "county": "Nairobi", "dob": "1996-04-02"}}}
        verctx = await b.new_context(device_scale_factor=2)
        vt = await verctx.new_page()
        await seed(vt, NEWTUT, SETUP_DONE)
        await vt.set_viewport_size({"width": 1440, "height": 900})
        await vt.goto(BASE + "/tutor/profile.html", wait_until="load")
        await vt.wait_for_timeout(900)
        await vt.screenshot(path=str(OUT / "28-verification-before.png"))
        print("shot 28-verification-before.png")
        await vt.click('[data-vsub^="tsc:"]')
        await vt.wait_for_timeout(400)
        await vt.fill("#vRef", "TSC/2021/998877")
        pdf = pathlib.Path("/tmp/tsc-certificate.pdf")
        pdf.write_bytes(b"%PDF-1.4\n" + b"0" * 5200 + b"\n%%EOF\n")
        await vt.set_input_files("#vFile", str(pdf))
        await vt.wait_for_timeout(900)
        await vt.fill("#vNote", "Registration certificate, renewed January this year.")
        await vt.click("#vSend")
        await vt.wait_for_timeout(1400)
        await vt.screenshot(path=str(OUT / "29-verification-sent.png"))
        print("shot 29-verification-sent.png")
        await vt.click('[data-own-doc="tsc"]')
        await vt.wait_for_timeout(700)
        await vt.screenshot(path=str(OUT / "30-verification-preview.png"))
        print("shot 30-verification-preview.png")
        await vt.keyboard.press("Escape")
        await vt.wait_for_timeout(300)
        # the reviewer, on the same device
        adm2 = await verctx.new_page()
        await seed(adm2, ADMIN)
        await adm2.set_viewport_size({"width": 1440, "height": 900})
        await adm2.goto(BASE + "/admin/users.html", wait_until="load")
        await adm2.wait_for_timeout(1200)
        await adm2.evaluate("""() => {
          const btn = document.querySelector('[data-adact^="verify:tx-"]');
          if (btn) btn.scrollIntoView({block: 'center'});
        }""")
        await adm2.wait_for_timeout(500)
        await adm2.screenshot(path=str(OUT / "31-reviewer-list.png"))
        print("shot 31-reviewer-list.png")
        await adm2.click('[data-adact^="verify:tx-"]')
        await adm2.wait_for_timeout(900)
        await adm2.screenshot(path=str(OUT / "32-reviewer-drawer.png"))
        print("shot 32-reviewer-drawer.png")
        # close the drawer, then open the same document from the table below it:
        # one click from the list a reviewer actually scans
        await adm2.keyboard.press("Escape")
        await adm2.wait_for_timeout(400)
        row = await adm2.query_selector('td [data-docview^="tx-"]')
        if row:
            await adm2.evaluate("""() => {
              const b = document.querySelector('td [data-docview^="tx-"]');
              if (b) b.scrollIntoView({block: 'center'});
            }""")
            await adm2.wait_for_timeout(300)
            await adm2.click('td [data-docview^="tx-"]')
            await adm2.wait_for_timeout(900)
            await adm2.screenshot(path=str(OUT / "33-reviewer-document.png"))
            print("shot 33-reviewer-document.png")
        await verctx.close()

        les = await ctx.new_page()
        await seed(les, {}, LESSON)
        # no sign-in, no chooser: the link lands on the pre-join card — camera,
        # name, one button — the same card a signed-in person sees
        await shot(les, "/lesson/index.html?b=1042", "11-demo-call-offer.png", wait=1700)
        await shot(les, "/lesson/index.html?b=1042", "12-demo-call-offer-dark.png", theme="dark", wait=1700)
        await shot(les, "/lesson/index.html?b=1042", "22-lesson-lobby.png", wait=1500)
        await les.click("#selfMicBtn")
        await les.wait_for_timeout(500)
        await les.screenshot(path=str(OUT / "22-lesson-lobby.png"))
        print("shot 22-lesson-lobby.png (muted)")
        await les.click("#joinBtn")
        # the live room needs the toasts to clear: they sit over the controls
        await les.wait_for_timeout(4200)
        await les.screenshot(path=str(OUT / "13-demo-call-live.png"))
        print("shot 13-demo-call-live.png")
        # the notes rail, with a real note in it. The call is the default view,
        # so the panel is asked for — pressing it is what brings the column back
        await les.click("#ctlPanel")
        await les.wait_for_timeout(600)
        await les.screenshot(path=str(OUT / "24-lesson-split.png"))
        print("shot 24-lesson-split.png (call, board and panel)")
        await les.click("#tabNotes")
        await les.wait_for_timeout(400)
        await les.click("#editNotes")
        await les.wait_for_timeout(300)
        await les.fill(
            "#notesBox",
            "Algebra and indices: the laws worked through on the board.\nStill shaky: negative fractional indices.\nBefore next time: exercise 4, questions 3 to 9."
        )
        await les.wait_for_timeout(600)
        await les.keyboard.press("Escape")
        await les.wait_for_timeout(500)
        await les.screenshot(path=str(OUT / "25-lesson-live-notes.png"))
        print("shot 25-lesson-live-notes.png")
        # the board on demand: full screen, then a corner of faces
        await les.click('#viewSwitch [data-view="board"]')
        await les.wait_for_timeout(700)
        await les.screenshot(path=str(OUT / "23-lesson-board-full.png"))
        print("shot 23-lesson-board-full.png")
        await les.click('#viewSwitch [data-view="gallery"]')
        await les.wait_for_timeout(700)
        await les.screenshot(path=str(OUT / "26-lesson-gallery.png"))
        print("shot 26-lesson-gallery.png (back to the call)")
        # a group lesson: the tutor's seat list, opened from the People tab
        grp = await ctx.new_page()
        await seed(grp, {}, LESSON)
        await grp.set_viewport_size({"width": 1440, "height": 900})
        await grp.goto(BASE + "/lesson/index.html?b=1042&as=tutor", wait_until="load")
        await grp.wait_for_timeout(1500)
        await grp.screenshot(path=str(OUT / "37-group-lobby.png"))
        print("shot 37-group-lobby.png")
        await grp.click("#joinBtn")
        await grp.wait_for_timeout(4200)
        await grp.click("#ctlPanel")
        await grp.wait_for_timeout(600)
        await grp.click("#tabPeople")
        await grp.wait_for_timeout(400)
        await grp.click("#inviteStudentBtn")
        await grp.wait_for_timeout(600)
        await grp.screenshot(path=str(OUT / "36-group-invite.png"))
        print("shot 36-group-invite.png")
        await grp.keyboard.press("Escape")
        await grp.wait_for_timeout(300)
        await les.set_viewport_size({"width": 390, "height": 844})
        await les.wait_for_timeout(700)
        await les.screenshot(path=str(OUT / "14-demo-call-live-phone.png"))
        print("shot 14-demo-call-live-phone.png")
        await b.close()


asyncio.run(main())
