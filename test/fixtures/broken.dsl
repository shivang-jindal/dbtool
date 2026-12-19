# Intentionally broken schema used by the tests.
table users {
  id pk;
  id varchar(10);
}

table users {
  email varchar(10) -> ghosts.id;
  index (missing);
}

table order {
  select varchar(10);
}
