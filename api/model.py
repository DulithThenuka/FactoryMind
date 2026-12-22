"""Synthetic experiment only. Each row represents a different simulated machine."""
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import average_precision_score, brier_score_loss, f1_score, accuracy_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


def cohort(seed, size):
    rng = np.random.default_rng(seed)
    wear = rng.beta(1.4, 3, size)
    load = rng.uniform(3, 20, size)
    temp = 39 + 46 * wear + .65 * load + rng.normal(0, 5, size)
    vibration = .5 + 7 * wear + rng.normal(0, .85, size)
    # Hidden degradation plus a random shock during the following simulated day.
    failed = wear + .005 * load + rng.normal(0, .1, size) > .76
    return np.column_stack((temp, np.maximum(.1, vibration), load)), failed


def experiment():
    x, y = cohort(42, 6000)
    test, truth = cohort(43, 2000)
    models = {
        'Logistic regression': make_pipeline(StandardScaler(), LogisticRegression()),
        'Random forest': RandomForestClassifier(n_estimators=60, min_samples_leaf=15, random_state=42)
    }
    report = {}
    for name, model in models.items():
        p = model.fit(x, y).predict_proba(test)[:, 1]
        report[name] = dict(accuracy=accuracy_score(truth, p >= .5),
                            f1=f1_score(truth, p >= .5),
                            ap=average_precision_score(truth, p),
                            brier=brier_score_loss(truth, p))
    return models['Logistic regression'], report


if __name__ == '__main__':
    print(experiment()[1])
