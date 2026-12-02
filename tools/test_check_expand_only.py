import subprocess
import unittest

import check_expand_only as gate

ACTIVE, CANDIDATE = "a" * 40, "b" * 40
PREFIX = gate.MIGRATIONS


def reasons(sql):
    return gate.review_sql(sql)


class StatementSplitTest(unittest.TestCase):
    def test_comments_strings_and_dollar_bodies_do_not_split_or_leak_statements(self):
        sql = """-- DROP TABLE a;
        /* DROP TABLE b; */
        CREATE FUNCTION f() RETURNS int AS $body$ BEGIN DELETE FROM t; RETURN 1; END $body$ LANGUAGE plpgsql;
        COMMENT ON TABLE t IS 'it''s; a DROP TABLE';
        GRANT SELECT ON t TO r"""
        parsed = gate.statements(sql)
        self.assertEqual(len(parsed), 3)
        self.assertTrue(all("delete" not in item and "drop table" not in item for item in parsed))

    def test_a_tagged_dollar_body_is_skipped_whole(self):
        self.assertEqual(len(gate.statements("CREATE FUNCTION f() AS $fn$ a; b; $fn$; SELECT 1")), 2)


class AdditiveTest(unittest.TestCase):
    def test_additive_statements_pass(self):
        for sql in (
            "CREATE TABLE public.t (id uuid PRIMARY KEY)",
            "CREATE INDEX i ON public.t (id)",
            "ALTER TABLE public.t ADD COLUMN c text",
            "ALTER TABLE public.t ADD CONSTRAINT ck CHECK (c <> '')",
            "CREATE POLICY p ON public.t USING (true)",
            "GRANT SELECT ON public.t TO etaye_runtime",
            "GRANT UPDATE (state) ON public.t TO etaye_runtime",
            "REVOKE ALL ON FUNCTION f(uuid) FROM PUBLIC",
            "ALTER TABLE public.t ADD COLUMN c integer NOT NULL DEFAULT 0",
            "CREATE TABLE public.t (id uuid); ALTER TABLE public.t ENABLE ROW LEVEL SECURITY; ALTER TABLE public.t FORCE ROW LEVEL SECURITY",
        ):
            with self.subTest(sql=sql):
                self.assertEqual(reasons(sql), [])

    def test_a_constraint_replaced_in_the_same_migration_passes(self):
        sql = ("ALTER TABLE public.t DROP CONSTRAINT ck_x; "
               "ALTER TABLE public.t ADD CONSTRAINT ck_x CHECK (a OR b)")
        self.assertEqual(reasons(sql), [])

    def test_a_policy_replaced_in_the_same_migration_passes(self):
        self.assertEqual(reasons("DROP POLICY IF EXISTS p ON public.t; CREATE POLICY p ON public.t USING (true)"), [])


class BreakingTest(unittest.TestCase):
    def test_destructive_or_unknown_statements_are_refused(self):
        for sql in (
            "DROP TABLE public.t",
            "ALTER TABLE public.t DROP COLUMN c",
            "ALTER TABLE public.t RENAME COLUMN a TO b",
            "ALTER TABLE public.t RENAME TO u",
            "ALTER TABLE public.t ALTER COLUMN c TYPE bigint",
            "ALTER TABLE public.t ALTER COLUMN c SET DATA TYPE bigint",
            "ALTER TABLE public.t ALTER COLUMN c SET NOT NULL",
            "ALTER TABLE public.t DROP CONSTRAINT ck_x",
            "DROP POLICY p ON public.t",
            "DROP INDEX i",
            "DROP FUNCTION f()",
            "TRUNCATE public.t",
            "DELETE FROM public.t",
            "UPDATE public.t SET a = 1",
            "INSERT INTO public.t VALUES (1)",
            "VACUUM public.t",
            "ALTER TABLE public.t DISABLE TRIGGER ALL",
            "ALTER TABLE public.t ADD COLUMN c integer NOT NULL",
            "ALTER TABLE public.t ADD c integer NOT NULL",
            "REVOKE SELECT ON public.patient FROM etaye_runtime",
            "SELECT setval('public.s', 1)",
            "SELECT public.reset_fixture()",
            "CREATE TRIGGER t BEFORE UPDATE ON public.appointment FOR EACH ROW EXECUTE FUNCTION f()",
            "ALTER TABLE public.appointment FORCE ROW LEVEL SECURITY",
            "ALTER TABLE public.appointment ENABLE ROW LEVEL SECURITY",
            "ALTER TABLE public.t OWNER TO etaye_runtime",
            "CREATE OR REPLACE FUNCTION f() RETURNS int AS $$ SELECT 1 $$ LANGUAGE sql",
            "CREATE OR REPLACE VIEW v AS SELECT 1",
            "SET LOCAL search_path = public",
        ):
            with self.subTest(sql=sql):
                self.assertTrue(reasons(sql), sql)

    def test_a_constraint_dropped_and_another_created_is_refused(self):
        sql = "ALTER TABLE public.t DROP CONSTRAINT ck_x; ALTER TABLE public.t ADD CONSTRAINT ck_y CHECK (a)"
        self.assertEqual(len(reasons(sql)), 1)

    def test_a_reason_never_carries_the_sql_text(self):
        reason = reasons("ALTER TABLE public.t ADD COLUMN c text DEFAULT 'secret-value'; DELETE FROM public.t WHERE x = 'hunter2'")[0]
        self.assertNotIn("hunter2", reason)
        self.assertNotIn("secret-value", reason)


def fake_git(listing, contents, listing_status=0):
    def run(*args):
        if args[0] == "diff":
            return subprocess.CompletedProcess(args, listing_status, stdout=listing, stderr=b"")
        path = args[1].split(":", 1)[1]
        if path in contents:
            return subprocess.CompletedProcess(args, 0, stdout=contents[path], stderr=b"")
        return subprocess.CompletedProcess(args, 1, stdout=b"", stderr=b"")
    return run


class RangeTest(unittest.TestCase):
    def test_added_additive_migrations_pass(self):
        path = f"{PREFIX}/V16__booking.sql"
        found, added = gate.review_range(ACTIVE, CANDIDATE, fake_git(f"A\0{path}\0".encode(), {path: b"CREATE TABLE t (a int);"}))
        self.assertEqual((found, added), ([], ["V16__booking.sql"]))

    def test_no_change_passes_with_nothing_added(self):
        self.assertEqual(gate.review_range(ACTIVE, CANDIDATE, fake_git(b"", {})), ([], []))

    def test_a_changed_or_removed_applied_migration_is_refused(self):
        for status in ("M", "D", "R", "T"):
            with self.subTest(status=status):
                path = f"{PREFIX}/V3__x.sql"
                found, _ = gate.review_range(ACTIVE, CANDIDATE, fake_git(f"{status}\0{path}\0".encode(), {}))
                self.assertTrue(any("immutable" in item for item in found))

    def test_an_unexpected_file_name_is_refused(self):
        path = f"{PREFIX}/notes.txt"
        found, _ = gate.review_range(ACTIVE, CANDIDATE, fake_git(f"A\0{path}\0".encode(), {}))
        self.assertTrue(any("unexpected migration file name" in item for item in found))

    def test_a_breaking_added_migration_is_refused_with_its_file(self):
        path = f"{PREFIX}/V17__drop.sql"
        found, _ = gate.review_range(ACTIVE, CANDIDATE, fake_git(f"A\0{path}\0".encode(), {path: b"DROP TABLE public.t;"}))
        self.assertTrue(found and found[0].startswith("V17__drop.sql:"))

    def test_an_unreadable_range_is_refused(self):
        found, _ = gate.review_range(ACTIVE, CANDIDATE, fake_git(b"", {}, listing_status=128))
        self.assertTrue(found)

    def test_an_unreadable_added_file_is_refused(self):
        path = f"{PREFIX}/V16__x.sql"
        found, _ = gate.review_range(ACTIVE, CANDIDATE, fake_git(f"A\0{path}\0".encode(), {}))
        self.assertTrue(any("unreadable" in item for item in found))


class CommandTest(unittest.TestCase):
    def test_arguments_must_be_two_full_shas(self):
        for argv in ([], [ACTIVE], [ACTIVE, "main"], ["--help", CANDIDATE], [ACTIVE, CANDIDATE, CANDIDATE]):
            with self.subTest(argv=argv):
                self.assertEqual(gate.main(argv), 2)

    def test_a_refusal_exits_3_and_a_pass_exits_0(self):
        from unittest.mock import patch
        with patch("check_expand_only.review_range", return_value=(["V1__x.sql: why"], [])):
            self.assertEqual(gate.main([ACTIVE, CANDIDATE]), gate.REFUSED)
        with patch("check_expand_only.review_range", return_value=([], ["V16__x.sql"])):
            self.assertEqual(gate.main([ACTIVE, CANDIDATE]), 0)

    def test_the_real_migrations_of_the_repository_are_additive_from_v15_to_v19(self):
        # The release that serves staging today and the merge of story 11.3, which carries V16, V18 and V19.
        serving, candidate = "5a71c40ec434cf36b0ab08cabac7471b1bb9ed4f", "ff4f3dab367ebea85e3ce58a36623fdac5617964"
        for revision in (serving, candidate):
            if subprocess.run(["git", "rev-parse", "--verify", f"{revision}^{{commit}}"], capture_output=True, check=False).returncode:
                self.skipTest("the releases are not in this (shallow) checkout")
        found, added = gate.review_range(serving, candidate)
        self.assertEqual(found, [])
        self.assertEqual([name.split("__")[0] for name in added], ["V16", "V18", "V19"])


if __name__ == "__main__":
    unittest.main()
