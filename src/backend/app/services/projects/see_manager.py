import asyncio
from collections import defaultdict


class ProjectSchedulerSSEManager:

    def __init__(self):
        self.connections = defaultdict(set)

    async def connect(self, user_id: int):
        queue = asyncio.Queue()
        self.connections[user_id].add(queue)
        return queue

    async def disconnect(self, user_id: int, queue):
        self.connections[user_id].discard(queue)

        if not self.connections[user_id]:
            self.connections.pop(user_id, None)

    async def publish(self, user_id: int):
        for queue in list(self.connections.get(user_id, [])):
            await queue.put("notification")


project_scheduler_sse_manager = ProjectSchedulerSSEManager()


class SummaryStatusSSEManager:

    def __init__(self):
        self.connections = defaultdict(set)

    async def connect(self, user_id: int, project_id: int):
        queue = asyncio.Queue()
        key = (user_id, project_id)
        self.connections.setdefault(key, set()).add(queue)
        return queue

    async def disconnect(self, user_id: int, project_id: int, queue):
        key = (user_id, project_id)
        self.connections.get(key, set()).discard(queue)

        if not self.connections.get(key):
            self.connections.pop(key, None)

    async def publish(self, user_id: int, project_id: int, status: str):
        for queue in list(self.connections.get((user_id, project_id), [])):
            await queue.put(status)


summary_status_sse_manager = SummaryStatusSSEManager()


class ExtractionStatusSSEManager:

    def __init__(self):
        self.connections = defaultdict(set)

    async def connect(self, user_id: int, project_id: int):
        queue = asyncio.Queue()
        key = (user_id, project_id)
        self.connections.setdefault(key, set()).add(queue)
        return queue

    async def disconnect(self, user_id: int, project_id: int, queue):
        key = (user_id, project_id)
        self.connections.get(key, set()).discard(queue)

        if not self.connections.get(key):
            self.connections.pop(key, None)

    async def publish(self, user_id: int, project_id: int, status: str):
        for queue in list(self.connections.get((user_id, project_id), [])):
            await queue.put(status)


extraction_status_sse_manager = ExtractionStatusSSEManager()


class ReminderSSEManager:
    def __init__(self):
        self.connections = defaultdict(set)

    async def connect(self, user_id: int):
        queue = asyncio.Queue()
        self.connections[user_id].add(queue)
        return queue

    async def disconnect(self, user_id: int, queue):
        self.connections[user_id].discard(queue)

        if not self.connections[user_id]:
            self.connections.pop(user_id, None)

    async def publish(self, user_id: int):
        for queue in list(self.connections.get(user_id, [])):
            await queue.put("reminder")


reminder_sse_manager = ReminderSSEManager()
