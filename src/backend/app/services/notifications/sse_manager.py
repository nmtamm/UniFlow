import asyncio
from collections import defaultdict


class NotificationSSEManager:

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


notification_sse_manager = NotificationSSEManager()
