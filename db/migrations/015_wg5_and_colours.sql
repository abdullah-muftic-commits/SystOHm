-- The official COST Action page (https://www.cost.eu/actions/CA25122/) lists five Working Groups.
-- Adds the fifth one where it is missing. Names, objectives and leadership stay editable in Administration.
insert into groups (slug, kind, code, name, description, objectives, color, icon, sort_order)
select 'wg5', 'wg', 'WG5', 'Integration support & impact promotion',
       'Supports integration across the Working Groups and promotes the impact of the Action.',
       'Objectives are configured by the Working Group leadership from the Memorandum of Understanding.', '#148294', 'combine', 5
where not exists (select 1 from groups where slug = 'wg5' or upper(code) = 'WG5');

-- Clearer default colours for the group patterns. Colours an administrator has already changed are left alone.
update groups set color = v.new from (values
  ('wg1', '#C2613A', '#D9482B'), ('wg2', '#B98A23', '#E5A220'), ('wg3', '#5F8A4B', '#23795A'),
  ('wg4', '#7A5A9A', '#5B4BA6'), ('mc', '#3F5E78', '#1F4E8C'), ('yri', '#C2477A', '#C93F7E')) as v(slug, old, new)
where groups.slug = v.slug and lower(groups.color) = lower(v.old);
