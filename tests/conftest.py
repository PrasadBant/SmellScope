"""Test isolation: run outputs (runs, reports, final-evaluation records) go to a throwaway directory,
never to the developer's real ./runs history. Bundled sample datasets are still read from ./data."""
import pytest


@pytest.fixture(scope="session", autouse=True)
def _isolated_run_storage(tmp_path_factory):
    mp = pytest.MonkeyPatch()
    mp.setenv("SMELLSCOPE_HOME", str(tmp_path_factory.mktemp("smellscope_runs")))
    yield
    mp.undo()
