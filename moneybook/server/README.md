# Money book: server part

Lives in the Apps Script project "JR Register (private app)".

1. Add `Book.gs` as a script file called `Book`.
2. In `Code.gs`, inside `JR_route_`, add before the final `else throw`:

```js
  } else if (mod === 'book') {
    if (JR_BOOK_PUB_.indexOf(fn) < 0) throw new Error('Unknown action.');
    r = MOD_BOOK[fn].apply(null, args);
```

3. Deploy > Manage deployments > the website deployment > Edit > New version. The address stays the same.
