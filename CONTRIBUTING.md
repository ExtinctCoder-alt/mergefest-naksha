# Contributing

Naksha is an open, interactive map of IIT Roorkee that everyone on campus uses, from freshers to parents on convocation day.
It is part of MergeFest 2026 by IMG, IIT Roorkee.
Check your change the way a fresher who has never been to the campus would.

## Setup

You need Node.js 22.18 or newer (24 recommended).

1. Fork [IMGIITRoorkee/mergefest-naksha](https://github.com/IMGIITRoorkee/mergefest-naksha) on GitHub, then clone your fork and add the original as `upstream`:

   ```sh
   git clone https://github.com/<your-username>/mergefest-naksha.git
   cd mergefest-naksha
   git remote add upstream https://github.com/IMGIITRoorkee/mergefest-naksha.git
   ```

2. Install and start the map:

   ```sh
   npm ci
   npm run dev
   ```

3. Open the link it prints, usually http://localhost:5173. You should see the map of the campus with coloured dots on it.

## Checks

Before pushing, run:

```sh
npm run check-data
npm test
npm run typecheck
npm run build
```

CI runs the same ones on your pull request.

## Picking an issue

Issues are labelled by difficulty: [easy](https://github.com/IMGIITRoorkee/mergefest-naksha/labels/easy), [medium](https://github.com/IMGIITRoorkee/mergefest-naksha/labels/medium) and [hard](https://github.com/IMGIITRoorkee/mergefest-naksha/labels/hard).
Comment on an open issue to ask for it, and wait to be assigned before starting.
If the issue asks for a proposal, post your plan as a comment first and wait for a maintainer to agree.
Follow the MergeFest rules at https://mergefest.channeli.in.
Branch from an up-to-date `main`: run `git fetch upstream` and `git switch -c <branch> upstream/main`.

## Pull requests

- One issue per pull request, from a branch in your fork.
- The pull request must close that issue (`Closes #12`), and you must be assigned to it. CI fails without it.
- The title says what the pull request does, e.g. "Add the Electrical Engineering department". It becomes the commit message when merged, so leave out issue numbers and prefixes like `feat:`.
- If it isn't finished yet, open it as a draft. You still get a preview link.
- Add or update tests in `test/` if you change how the data is checked or how something is computed.
- Add a screenshot of your change on the map (before and after, if you changed something that was already there). Add a screen recording if it involves clicking, dragging or animation.
- Fill in every section of the pull request template: a **Summary** that shows the change as a diff, tree or diagram, **Evidence** as a before and after, and the **Merge Danger** (can a revert undo it, and what could break).

A bot comments a preview link on your pull request a few minutes after you open it.
It's the map built from your branch, so check that your change shows up there, ideally on your phone too.

## Review

Every pull request needs two things before it can be merged:

- **CI passes.** The `CI passed` and `Linked issue` checks must be green.
- **A maintainer approves it.** Maintainers are listed in [`.github/CODEOWNERS`](.github/CODEOWNERS) and are asked to review automatically, along with this repo's reviewers, when you open the pull request or mark it ready.

Reviewers may ask for changes. Push new commits to the same branch instead of opening a new pull request, reply to every comment, and resolve a conversation only once you've dealt with it. A new push dismisses earlier approvals, so ask for a re-review when you're done. Maintainers squash-merge, so your pull request title becomes the commit message.

## Ground rules

For data, trust only OpenStreetMap and your own eyes.
An AI tool can't tell you where the library's entrance is.
Never copy places from Google Maps or another map.

### Adding or fixing a place

1. Read [data/README.md](data/README.md), especially where data may and may not come from.
2. If the place is already on OpenStreetMap, you can add it with one command:

   ```sh
   npm run add-place -- way/408149338 --category academic
   ```

   This fetches the `node`, `way`, or `relation` from OpenStreetMap, computes a centre point, generates an `id` from its `name`, validates the result, and adds it to `data/places.geojson`. Check the printed `id` and `name` and edit them in `data/places.geojson` if needed (or copy an existing line and change it by hand). The order of lines doesn't matter, as `npm run fix-data` sorts places by `id`.
3. Run `npm run fix-data`, then `npm run check-data`.
4. Open the map with `npm run dev` and check that your dot sits on the right building.

If the place is wrong or missing on OpenStreetMap itself, you're welcome to fix it there too, and link your OpenStreetMap changeset in the pull request.

## Reporting bugs and security issues

Open an issue using the bug report template, and say what you did, what you expected and what you saw instead.
Add a screenshot and your browser and device if it's about how the map looks.

Don't open a public issue for a security problem, such as a way to leak data or run code you shouldn't. Message a maintainer from [`.github/CODEOWNERS`](.github/CODEOWNERS) privately instead.

## AI tools

You can use AI tools, but say which ones in the pull request, and be ready to explain every line of your code.
