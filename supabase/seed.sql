-- Thread & Co. catalogue: 8 clothing items, prices in VND (đồng, no decimals).
-- Images are local placeholders in public/products/.
insert into public.products (id, name, description, price_minor, image_url) values
  ('linen-shirt',    'Linen Camp Shirt',      'Breathable washed linen, relaxed fit, coconut buttons.',   459000, '/products/linen-shirt.svg'),
  ('oxford-shirt',   'Everyday Oxford Shirt', 'Soft brushed cotton oxford with a button-down collar.',   529000, '/products/oxford-shirt.svg'),
  ('basic-tee',      'Heavyweight Tee',       '240 gsm combed cotton tee that keeps its shape.',          199000, '/products/basic-tee.svg'),
  ('chino-pants',    'Tapered Chinos',        'Stretch twill chinos with a tapered leg.',                 649000, '/products/chino-pants.svg'),
  ('denim-jacket',   'Indigo Denim Jacket',   'Rigid 13 oz denim, ages with every wear.',                 1190000, '/products/denim-jacket.svg'),
  ('knit-sweater',   'Merino Crew Knit',      'Fine merino wool crew neck for cool evenings.',            899000, '/products/knit-sweater.svg'),
  ('pleated-skirt',  'Pleated Midi Skirt',    'Flowing satin-finish midi skirt with an elastic waist.',   579000, '/products/pleated-skirt.svg'),
  ('canvas-tote',    'Canvas Tote Bag',       'Heavy canvas tote with an inside pocket.',                 149000, '/products/canvas-tote.svg')
on conflict (id) do update set
  name        = excluded.name,
  description = excluded.description,
  price_minor = excluded.price_minor,
  image_url   = excluded.image_url;
