import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, call
import release as r
import sys
from unittest.mock import Mock
if sys.platform == 'win32':
    sys.modules['fcntl'] = Mock(LOCK_EX=2, LOCK_NB=4)


class Tests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.old = ['blue', 'a'*40]
        self.new = ['green', 'b'*40]
        (self.root/'active').write_text(' '.join(self.old))
        self.enterContext(patch.object(r, 'ROOT', self.root))
        for name in ['external','probe','route','compose','run','prepare','images']:
            setattr(self, name, self.enterContext(patch.object(r,name)))
        self.images.return_value = {}
        self.enterContext(patch.object(r.time, 'sleep'))
        self.enterContext(patch.object(r.time, 'monotonic', side_effect=[0,301]))

    def test_verified_switch(self):
        r.promote(self.old, self.new)
        self.route.assert_called_once_with(*self.new)
        self.assertEqual((self.root/'active').read_text(), ' '.join(self.new))

    def test_bad_origin_reverts_both_routes(self):
        self.external.side_effect = [RuntimeError('bad origin'), None]
        with self.assertRaises(RuntimeError):
            r.promote(self.old, self.new)
        self.assertEqual(self.route.call_args_list,[call(*self.new),call(*self.old)])
        self.assertEqual((self.root/'active').read_text(), ' '.join(self.old))

    def test_candidate_unhealthy(self):
        self.probe.side_effect = RuntimeError()
        with self.assertRaises(RuntimeError):
            r.promote(self.old, self.new)
        self.route.assert_not_called()

    def test_backup_failure_blocks_migrations(self):
        self.run.side_effect = RuntimeError('backup')
        with self.assertRaisesRegex(RuntimeError, 'backup'):
            r.main('deploy', self.new[1], '123-1')
        self.compose.assert_called_once_with(*self.new, 'config', '--quiet')
        self.route.assert_not_called()

    def test_rollback_skips_migrations(self):
        r.main('rollback', self.new[1], '123-2')
        self.run.assert_called_once_with('/usr/local/lib/onecommunity/backup.sh','123-2')
        self.assertFalse(any('migrate' in c.args for c in self.compose.call_args_list))

    def test_invalid_input_before_io(self):
        with self.assertRaises(RuntimeError):
            r.main('deploy', '../invalid', '123-1')
        self.run.assert_not_called()

    def test_missing_bootstrap(self):
        (self.root/'active').unlink()
        with self.assertRaises(FileNotFoundError):
            r.main('deploy', self.new[1], '123-1')
        self.run.assert_not_called()


if __name__ == '__main__':
    unittest.main()
