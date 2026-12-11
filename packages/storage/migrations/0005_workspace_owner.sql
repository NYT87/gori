-- Workspace owners (#67): the earliest member of each workspace that has no owner becomes its owner. Later members stay admin.
UPDATE workspace_members SET role = 'owner'
WHERE NOT EXISTS (
    SELECT 1 FROM workspace_members o
    WHERE o.workspace_id = workspace_members.workspace_id AND o.role = 'owner'
  )
  AND user_id = (
    SELECT m.user_id FROM workspace_members m
    WHERE m.workspace_id = workspace_members.workspace_id
    ORDER BY m.created_at, m.user_id
    LIMIT 1
  );
