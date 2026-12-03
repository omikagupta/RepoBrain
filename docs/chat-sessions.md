# Saved repository conversations

Apply migration `0011_chat_sessions` with `uv run alembic upgrade head`
before starting the upgraded backend. The migration adds one table and
leaves existing snapshots and research data intact. It is forward-only.

In **AI answers**, create a conversation or reopen one from the sidebar.
The first saved question supplies the title. Conversation URLs restore the
same session after refresh. Each session can contain up to 16 saved turns,
and each workspace can keep up to 40 conversations. The sidebar shows ten
conversations per page. Delete a saved conversation to free capacity.

The server saves completed answer and abstention responses with their
question, retrieval mode, context hints, validated citations and available
metrics. Failed requests and drafts have no saved turn. Editing or
regenerating the latest turn replaces it. Retry reuses the request ID,
and a revision check prevents concurrent requests from appending or
replacing a turn twice. Simultaneous requests can start generation before
one commits. The losing write cannot overwrite the saved result.

Records remain until a user deletes the conversation, the workspace or
snapshot is deleted, or hosted access to the repository is revoked. Removing
a local project that shares an accessible public snapshot keeps its
conversations. Hosted, private ZIP, and read-only generation restrictions
still apply. Database backups can retain deleted conversations according to
the operator's backup retention policy.
