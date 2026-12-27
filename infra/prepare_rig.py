"""Regenerate the derived CC BY 4.0 UCI feature table from the original ZIP."""

from pathlib import Path
import sys
import zipfile
import numpy as np

with zipfile.ZipFile(sys.argv[1]) as archive:

    def series(name):
        with archive.open(name + ".txt") as stream:
            return np.loadtxt(stream)

    values = [series(name).mean(axis=1) for name in ("TS1", "VS1", "FS1")]
    target = (series("profile")[:, 0] == 3).astype(int)
    assert len(target) == 2205 and target.sum() == 732
    np.savetxt(
        Path(__file__).resolve().parents[1] / "api/rig.csv",
        np.column_stack([*values, target]),
        delimiter=",",
        fmt=["%.5f"] * 3 + ["%d"],
        header="TS1_mean,VS1_mean,FS1_mean,cooler_3pct",
        comments="",
    )
