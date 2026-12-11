self.addEventListener('push', (event) => {
  const payload = event.data?.json();
  if (!payload || typeof payload.tag !== 'string') return;
  event.waitUntil(self.registration.showNotification('LifeOS event reminder', {
    body: 'Open your notification center to see the event.',
    tag: payload.tag,
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/notifications'));
});
