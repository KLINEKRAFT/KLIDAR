-- Snapshot bucket limits (KL-048). The app only ever stores JPEG map snapshots of a few
-- hundred kilobytes; without a limit a signed-in session could store any file of any size.
-- Safe to re-run: it sets the same two values each time and touches nothing else.
update storage.buckets
   set file_size_limit = 8388608,            -- 8 MB
       allowed_mime_types = array['image/jpeg']
 where id = 'find-snapshots';
