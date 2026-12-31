# Tasks

## 1. Server

- [x] 1.1 `coffee/play_now` and `coffee/play_next`, refused by `api/queue/add` and written into the page. Tests in `test_add_api.py`, `test_template.py` and `test_extension.py`.
- [x] 1.2 No album "YouTube Playlist". Test in `test_state.py`.

## 2. Web

- [x] 2.1 One button per result, the others when unfolded or behind "More". Contract tests, and "Past the queue only from an unfolded song" in `web/layout/search.spec.ts`.
- [x] 2.2 The popup's types, sources and covers, and the song details.
- [x] 2.3 Pour's queue fills its column. Test in `web/layout/templates.spec.ts`.

## 3. Checks

- [x] 3.1 `make check`, `make layout` and `make e2e`.
- [x] 3.2 Tried on a real Mopidy, with both settings on and off.
