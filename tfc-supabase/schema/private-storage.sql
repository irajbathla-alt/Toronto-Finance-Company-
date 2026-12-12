-- Already deployed to TFC Canada project rhevzapnzfceecfwvicp.
-- Private Storage is deliberately inaccessible to browser clients until
-- Firebase third-party Auth and object-level authorization are verified.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values
 ('tfc-client-documents','tfc-client-documents',false,26214400,array['application/pdf','image/jpeg','image/png','image/webp']),
 ('tfc-signed-applications','tfc-signed-applications',false,26214400,array['application/pdf'])
on conflict (id) do nothing;
