# Agent Reach connector

Import the bytes of an existing Agent Reach v1 result. This package never
executes Agent Reach or connects to a platform. It depends only on
`quietowl-acquisition`.

From the repository root, install both local packages in a virtual environment.

```sh
python3 -m pip install ./packages/acquisition ./connectors/agent-reach
```

```python
from contextlib import closing
from pathlib import Path
from quietowl.acquisition import connect, replay
from quietowl.agent_reach import import_reach

with closing(connect(":memory:")) as db:
    payload = Path("examples/reach-v1.json").read_bytes()
    result = import_reach(db, payload, operation="clip-42-zh", scope="lab")
    assert result["status"] == "ok"
    print(next(replay(db, "lab"))["items"][0]["facet"])
```

For offline reprocessing, pass `reader=read_reach` from `quietowl.agent_reach`
to `quietowl.acquisition.reparse(db, scope, seq, reader=read_reach)`. The
connector derives the comparison key for non-listings from channel, action
and backend. Listings stay scoped to the operation. These keys match
existing Agent Reach observations.
