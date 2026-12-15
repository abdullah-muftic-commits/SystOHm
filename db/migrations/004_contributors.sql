-- Editors record contributions (the collaboration server writes these as the editing user).
create policy doc_contrib_write on document_contributors for insert with check (app.can_edit(resource_id));
create policy doc_contrib_update on document_contributors for update using (app.can_edit(resource_id)) with check (app.can_edit(resource_id));
