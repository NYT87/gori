# @gorihq/dashboard

Gori's operator dashboard (`/admin/`) and member dashboard (`/dashboard/`, with the sign-in page at `/`): plain static files in
`public/` (ES modules, no build step), English and Korean, light and dark. The Gori Node server and Worker serve them; a
deployment that builds on Gori can copy `public/` and add its own modules (see the `dashboard` plugin hook).

```sh
npm install @gorihq/dashboard
```

```js
const publicDir = new URL('public/', import.meta.resolve('@gorihq/dashboard/package.json'));
```

Part of [Gori](https://github.com/NYT87/gori) (Apache-2.0); see the [operations guide](https://github.com/NYT87/gori/blob/main/docs/operations.md)
and the [plugin hooks](https://github.com/NYT87/gori/blob/main/docs/development.md#plugins).
