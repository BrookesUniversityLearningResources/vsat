Create a file `.env` at the root of the project:

```shell
touch .env
```

> ⚠️ Do not add this file to Git because it contains values that should not be
> shared publicly.
>
> Note that this file is explicitly ignored by Git in
> [the `.gitignore` file](./gitignore).

Populate it with the following environment variables:
```
NODE_ENV=development
PORT=3000
DATABASE_URL=
CLOUDINARY_URL=
MAGIC_SECRET_KEY=
MAGIC_PUBLISHABLE_KEY=
NODE_V8_COVERAGE=./coverage
```

Optional (development only):

```
DEV_AUTH_BYPASS=1
DEV_AUTH_BYPASS_ALLOWED_HOSTS=vsat-dev-a59e8b7d8397.herokuapp.com
DEV_AUTH_BYPASS_EMAIL=dev@localhost
DEV_AUTH_BYPASS_NAME=Dev User
DEV_DISABLE_COEP=1
DEV_DISABLE_OVERLAY=1
DEV_API_PORT=3001
STEWARD_EMAILS=steward@example.com,second@example.com
DEV_STEWARD_TOGGLE=1
```

`DEV_AUTH_BYPASS` applies to local development hosts (`localhost`,
`127.0.0.1`, `::1`, or `*.localhost`) when `NODE_ENV=development`. It can also
be enabled for specific non-local hosts by setting the comma-separated
`DEV_AUTH_BYPASS_ALLOWED_HOSTS` list; use this only for temporary QA
environments.

Optional (any deployment):

```
VSAT_PHOTOSPHERES=false
```

`VSAT_PHOTOSPHERES=false` makes the deployment 2D-only. Every story and scene
is read as 2D whatever mode is stored, `?view=360`/`?view=poster` are ignored,
the editor's Preview is flat, and the 360°/2D mode controls are hidden. The
VSATLATARIUM is unaffected. It defaults to `true`.

```
VSAT_USAGE_TRACKING=true
```

`VSAT_USAGE_TRACKING=true` records how long each author actively spends on
the edit story page and the preview story page, for usage reporting. Time
counts while the page's tab is visible and the author has used the mouse,
keyboard or touch in the last 2 minutes. It defaults to `false`; this is
tracking of authors' behaviour, so let them know before turning it on.

```
REPORT_VIEWER_EMAILS=researcher@example.org,lead@example.org
REPORT_PSEUDONYMOUS=1
```

`REPORT_VIEWER_EMAILS` lists who may download the usage report at
`/api/report/usage.csv` (see [usage-report.md](./usage-report.md)). It is
comma-separated and case-insensitive. Unlike `STEWARD_EMAILS` there is no `*`
wildcard and stewards aren't included automatically: unset or empty means
nobody. `REPORT_PSEUDONYMOUS=1` makes that URL always replace emails with
`user-<id>` pseudonyms, whatever the request asks for.

> You'll need to ask
> [someone on the team](https://github.com/BrookesUniversityLearningResources/vsat/graphs/contributors)
> for the values.
