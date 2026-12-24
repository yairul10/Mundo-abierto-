-- Apply only in a verified isolated environment until deletion is complete.
-- Retain rows until the corresponding room has been handled and verified.
CREATE TABLE IF NOT EXISTS privacy_account_rooms (
 account_id TEXT NOT NULL,
 room_id TEXT NOT NULL,
 PRIMARY KEY(account_id,room_id)
);
