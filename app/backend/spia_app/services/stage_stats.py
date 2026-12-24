"""Time spent in each stage, per hour and agent, for the dashboard (RF27).

The audit log keeps about five ``stage`` events per run, so summing them again at every
refresh is what made the dashboard slow. Events never change (RF21), so those older than
``SETTLED`` are summed once and the sums are kept in memory; each question then reads only the
newer events and the hour cut by the start of the period. The result is the same as a sum over
the whole log. Retention removes the oldest events: the sums are then made again.
"""

from __future__ import annotations

import threading
from collections import defaultdict
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from typing import NamedTuple

from sqlalchemy import Connection, Select, func, select

from spia_app.storage.schema import event, run

# The run is saved just after its stage events, and its agent is known only then.
SETTLED = timedelta(minutes=10)
HOUR = 13  # length of "YYYY-MM-DDTHH"


class StageSum(NamedTuple):
    hour: str
    stage: str
    us: int
    n: int


class _Kept(NamedTuple):
    stage: str
    agent_id: str | None
    us: int
    n: int


def _iso(moment: datetime) -> str:
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


class StageStats:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._first: int | None = None  # oldest event when the sums were made
        self._through = 0  # every event up to this one is in the sums
        self._hours: dict[str, list[_Kept]] = {}
        self._every_agent: dict[str, list[StageSum]] = {}  # the same, all agents together
        self._span: dict[str, tuple[int, int]] = {}  # hour -> its first and last event

    def sums(
        self, conn: Connection, since: str | None = None, agent_id: str | None = None
    ) -> list[StageSum]:
        with self._lock:
            self._refresh(conn)
            cut = since[:HOUR] if since else ""
            if agent_id is None:
                out = [s for hour, sums in self._every_agent.items() if hour > cut for s in sums]
            else:
                out = [
                    StageSum(hour, k.stage, k.us, k.n)
                    for hour, kept in self._hours.items()
                    if hour > cut
                    for k in kept
                    if k.agent_id == agent_id
                ]
            newer = _grouped(agent_id).where(event.c.seq > self._through)
            if since:
                newer = newer.where(event.c.ts_utc >= since)
                if cut in self._span:
                    low, high = self._span[cut]
                    part = _grouped(agent_id).where(
                        event.c.seq.between(low, high),
                        event.c.ts_utc >= since,
                        func.substr(event.c.ts_utc, 1, HOUR) == cut,
                    )
                    out += [StageSum(r.hour, r.stage, r.us, r.n) for r in conn.execute(part)]
            out += [StageSum(r.hour, r.stage, r.us, r.n) for r in conn.execute(newer)]
        return out

    def _refresh(self, conn: Connection) -> None:
        first = conn.execute(select(func.min(event.c.seq))).scalar()
        if first != self._first:
            self._first, self._through = first, 0
            self._hours, self._every_agent, self._span = {}, {}, {}
        if first is None:
            return
        # The newest event is read first: one written meanwhile is not settled, so it waits.
        newest = conn.execute(select(func.max(event.c.seq))).scalar() or 0
        settled = _iso(datetime.now(UTC) - SETTLED)
        after = (event.c.seq > self._through, event.c.seq <= newest)
        fresh = select(func.min(event.c.seq)).where(*after, event.c.ts_utc >= settled)
        stop = conn.execute(fresh).scalar() or newest + 1
        if stop <= self._through + 1:
            return
        rows = conn.execute(
            _grouped(by_agent=True)
            .add_columns(func.min(event.c.seq).label("low"), func.max(event.c.seq).label("high"))
            .where(*after, event.c.seq < stop)
        )
        hours: dict[str, list[_Kept]] = defaultdict(list, self._hours)
        for r in rows:
            hours[r.hour].append(_Kept(r.stage, r.agent_id, r.us, r.n))
            low, high = self._span.get(r.hour, (r.low, r.high))
            self._span[r.hour] = (min(low, r.low), max(high, r.high))
        self._hours = {h: _merged(kept) for h, kept in hours.items()}
        self._every_agent = {
            h: [
                StageSum(h, k.stage, k.us, k.n)
                for k in _merged(k._replace(agent_id=None) for k in kept)
            ]
            for h, kept in self._hours.items()
        }
        self._through = stop - 1


def _grouped(agent_id: str | None = None, *, by_agent: bool = False) -> Select[tuple[object, ...]]:
    hour = func.substr(event.c.ts_utc, 1, HOUR).label("hour")
    keys = [hour, event.c.stage]
    if by_agent:
        keys.append(run.c.agent_id)
    q: Select[tuple[object, ...]] = select(
        *keys, func.sum(event.c.duration_us).label("us"), func.count().label("n")
    ).where(event.c.type == "stage", event.c.duration_us.is_not(None))
    if by_agent:
        q = q.outerjoin(run, run.c.id == event.c.run_id)
    elif agent_id is not None:
        # EXISTS, not a join: SQLite would begin with every run of the agent, for a few events.
        of_agent = select(run.c.id).where(run.c.id == event.c.run_id, run.c.agent_id == agent_id)
        q = q.where(of_agent.exists())
    return q.group_by(*keys)


def _merged(kept: Iterable[_Kept]) -> list[_Kept]:
    total: dict[tuple[str, str | None], list[int]] = {}
    for k in kept:
        entry = total.setdefault((k.stage, k.agent_id), [0, 0])
        entry[0] += k.us
        entry[1] += k.n
    return [_Kept(stage, agent, us, n) for (stage, agent), (us, n) in total.items()]
