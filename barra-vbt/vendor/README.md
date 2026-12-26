# MP4Box.js 2.6.0

[GPAC / MP4Box.js](https://github.com/gpac/mp4box.js) · BSD-3-Clause, see
[mp4box.LICENSE.txt](mp4box.LICENSE.txt). No runtime fetch or npm install.

Source: https://registry.npmjs.org/mp4box/-/mp4box-2.6.0.tgz

npm integrity: `sha512-qsq+0GXcZfbrDpG6CrSsooha4R9+lMBnYGaaIjKgD/7dSddyERe9Q2FaGceXFvGfRLuAJkFrbI6MOZZInAVpGQ==`

Rebuild in an empty temporary directory; copy only the bundle and license:

```sh
npm pack mp4box@2.6.0 --ignore-scripts
tar -xf mp4box-2.6.0.tgz
npm exec --yes --package esbuild@0.28.2 -- esbuild package/dist/mp4box.all.mjs --bundle --minify --format=iife --global-name=MP4Box --target=es2020 --banner:js='/*! MP4Box.js 2.6.0 | https://github.com/gpac/mp4box.js | BSD-3-Clause: mp4box.LICENSE.txt */' --outfile=mp4box.min.js
cp package/LICENSE mp4box.LICENSE.txt
```
