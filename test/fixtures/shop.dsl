# Small shop schema used by the tests.
table orgs {
  id pk;
  name varchar(120) not null;
  index (name);
}

table users {
  id pk;
  org_id -> orgs.id;
  email varchar(255) unique not null;
  created_at timestamp default now;
}

table orders {
  id pk;
  user_id -> users.id not null;
  total decimal(10, 2) default 0;
  placed_at timestamp default now;
  index (user_id, placed_at);
}
