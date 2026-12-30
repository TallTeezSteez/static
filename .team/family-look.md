# One family look

A firm rule: all the owner's apps look like one set made by one company. Clean, simple, professional. Where anything else disagrees with this page, this page wins.

## The same in every app
The font, the text sizes, spacing, screen scaling, buttons, icons, the list of themes, sign-in page, settings pages, profile picture and account menu, empty screens, error messages, and how it all works on phone, tablet and PC.

## What makes each app its own
Its name, logo, one main color, its layout, its words, and one signature idea. Nothing else.

## One home
- The look lives in the `theme/` folder of the owner's app-team repo, with a version. An app holds an exact copy in `theme/` and never changes it there.
- `.team/run.cmd look.py --update` copies the newest into an app, from the app-team folder on the PC (pull it first). A brand-new app gets it from the installer. Then look at every screen.
- `.team/run.cmd look.py` fails when an app is on an old version, changed its copy, or writes its own font, size or color. `precheck.py` runs it too. A branch that only updates team or progress files gets a reminder about an old version. Changes to the app still require the newest version. `look.py --all` counts how much an older app still does by hand.
- **Something's missing?** Add it to the look first, then use it. Never fix it in one app only.
- **A real exception,** like a color the user picked? Write `look: ok` and the reason on that line.
- Older app with hundreds of its own sizes? Only new lines are checked. Move the rest over one screen at a time.

Not there yet? Then finishing the look is the first job, before any new screen: one font for good, the 8 text sizes, settings, sign-in, account menu, empty screens and error messages.

## DESIGN.md: what's special about this app
One page, made before the first screen: who it's for and the mood, the one main color and its job, layout, motion, voice, the signature idea, and 3 real products we learn from with the principle we take from each. Font, sizes and spacing aren't in it; they come from the look.

1. Look at how the 3 products solve the same moment. Write down principles, not screens.
2. Make 2 or 3 directions as **real screens**, with real words, all inside the family look, on phone and PC. They differ in layout and idea, not only in color.
3. The owner picks one. Write down what he turned down, and why, on the directions page.

## Never generic
No purple gradients, no default Inter, no wall of same-size cards, no "AI startup" landing page, no icon in a tinted square above every heading, no made-up numbers or quotes. Original names, logos, icons and words. Test: cover the name. Could it be any app? Start again.

## Taste check, before the owner sees a screen
The UI designer does this on the running app, at 360 and 1440 wide, light and dark:
1. **Scripts first, free:** `look.py`, then `npx impeccable detect <address>` for tired AI habits, and an accessibility check (AccessLint) for contrast and labels.
2. **Then one look with fresh eyes,** with the design skills in `.team/toolkit.md`. What do I see first? Is it the main thing? What can go? Which three things would a good designer change?
3. **Side by side** with another of our apps. Same family? And with the picked direction.
4. **Fix what they flag,** or say why not. A tool that disagrees with this page is wrong.

Passing isn't the finish: looks are the owner's call.
