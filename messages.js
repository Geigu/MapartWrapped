const status = document.getElementById('board-status');
const list = document.getElementById('board-list');

fetch('assets/messages.txt', { cache: 'no-store' })
  .then(response => {
    if (!response.ok) throw new Error('Could not load messages');
    return response.text();
  })
  .then(text => {
    const messages = text.split(/\r\n|\n|\r/).filter(line => line.trim());
    for (const message of messages) {
      const item = document.createElement('li');
      item.textContent = message;
      list.appendChild(item);
    }
    status.textContent = messages.length ? '' : 'No messages have been published yet.';
  })
  .catch(() => {
    status.textContent = 'Messages could not be loaded. Please try again later.';
  });
