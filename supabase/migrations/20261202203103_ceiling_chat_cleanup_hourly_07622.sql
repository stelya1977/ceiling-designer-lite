select cron.schedule('ceiling-chat-cleanup-07622','17 * * * *','select ceiling_private.chat_cleanup_wake();');
