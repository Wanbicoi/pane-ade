# file-tree

A complete replacement for pane-ade's built-in explorer, written as a user pane:
its own server (directory listing, filesystem watching, pushes to the browser)
and its own React pane. It is the proof that a built-in can be replaced
end to end without touching pane-ade itself.

Install it by copying the folder into your config directory and selecting it:

```sh
cp -r docs/examples/user-panes/file-tree ~/.config/pane-ade/user-panes/
```

```json
{ "userPanes": { "slots": { "explorer": "file-tree" } } }
```

Restart pane-ade. If it fails to load, the built-in explorer stays and
`diagnostics.log` in the config folder says why. It declares the capabilities it uses in
`package.json` (`fs.read`, `fs.watch`); they are disclosed, not enforced.

Compare with the built-in in `packages/panes/explorer` (about 2,000 lines:
git status, keyboard navigation, icons, ignore rules). This one is deliberately
small.
