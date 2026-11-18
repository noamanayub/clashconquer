"""Validate this documentation library without contacting websites or changing files."""
from pathlib import Path
from urllib.parse import unquote, urlsplit
import hashlib
import json
import re
import sys


def main():
    root = Path(__file__).resolve().parents[1]
    errors = []
    markdown = sorted(root.rglob('*.md'))
    link_count = 0
    for path in markdown:
        content = path.read_text(encoding='utf-8-sig')
        if not content.strip():
            errors.append(f'Empty document: {path.relative_to(root)}')
        # Ignore fenced examples when checking Markdown links.
        prose = re.sub(r'```.*?```', '', content, flags=re.S)
        for target in re.findall(r'!?\[[^\]]*\]\(([^)]+)\)', prose):
            target = target.strip().strip('<>')
            parsed = urlsplit(target)
            if parsed.scheme or not parsed.path:
                continue
            resolved = (path.parent / unquote(parsed.path)).resolve()
            link_count += 1
            if not resolved.is_relative_to(root):
                errors.append(f'Link outside docs: {path.relative_to(root)} -> {target}')
            elif not resolved.exists():
                errors.append(f'Broken link: {path.relative_to(root)} -> {target}')
            elif parsed.fragment and resolved.suffix == '.md':
                headings = re.findall(r'^#+\s+(.+)$', resolved.read_text(encoding='utf-8-sig'), re.M)
                anchors = {re.sub(r'[^\w\- ]', '', h.lower()).replace(' ', '-') for h in headings}
                if parsed.fragment not in anchors:
                    errors.append(f'Missing anchor: {path.relative_to(root)} -> {target}')

    required = [
        'README.md', 'validation-report.md', 'requirements/original-requirements.md',
        'requirements/feature-coverage-matrix.md', 'requirements/gameplay-decisions.md',
        'requirements/coverage.json', 'research/README.md', 'research/reference-comparison.md',
        'research/voxiom.md', 'research/tribals.md', 'research/dojo-duel.md', 'research/nanquim.md',
        'research/suroi.md', 'research/evidence/README.md', 'research/evidence/tooling.md',
        'research/evidence/manifest.json', 'features/README.md', 'phases/README.md',
    ]
    for name in required:
        if not (root / name).is_file(): errors.append(f'Missing required file: {name}')

    feature_paths = sorted(p for p in (root / 'features').glob('*.md') if p.name != 'README.md')
    phase_paths = sorted((root / 'phases').glob('phase-*.md'))
    if len(phase_paths) != 8: errors.append(f'Expected 8 phase files; got {len(phase_paths)}')
    if len(feature_paths) != 29: errors.append(f'Expected 29 feature files; got {len(feature_paths)}')
    sections = ['Purpose and player flow', 'Reference findings', 'Proposed rules',
                'Frontend / game client', 'Backend authority', 'Persistence and interfaces',
                'Assets and dependencies', 'Failure handling', 'Acceptance criteria']
    for path in feature_paths:
        content = path.read_text(encoding='utf-8')
        for section in sections:
            if f'## {section}\n' not in content:
                errors.append(f'{path.name}: missing section {section}')
        phase_links = re.findall(r'\[Phase (\d)\]\(\.\./phases/([^)]+)\)', content)
        if not phase_links: errors.append(f'{path.name}: no delivery phase')
        for _, filename in phase_links:
            phase_path = root / 'phases' / filename
            if phase_path.exists() and f'../features/{path.name}' not in phase_path.read_text(encoding='utf-8'):
                errors.append(f'{path.name}: missing reverse feature assignment in {filename}')
    for path in phase_paths:
        content = path.read_text(encoding='utf-8')
        for section in ['Outcome and prerequisites', 'Ordered implementation tasks',
                        'Frontend and backend deliverables', 'Tests and scenarios', 'Exit gate']:
            if f'## {section}\n' not in content:
                errors.append(f'{path.name}: missing section {section}')

    coverage = json.loads((root / 'requirements/coverage.json').read_text(encoding='utf-8'))
    original = root / 'requirements/original-requirements.md'
    digest = hashlib.sha256(original.read_bytes()).hexdigest()
    if digest != coverage['source_sha256']: errors.append('Original source digest differs from recorded attachment digest')
    lines = original.read_text(encoding='utf-8-sig').splitlines()
    expected = {i for i, line in enumerate(lines, 1) if line.strip()
                and not line.strip().startswith('#')
                and not re.fullmatch(r'[-|\s]+', line.strip())}
    rows = coverage['requirements']
    actual = {r['source_line'] for r in rows}
    if actual != expected: errors.append(f'Coverage source lines differ: missing {expected-actual}, extra {actual-expected}')
    if len(rows) != len(actual): errors.append('Duplicate source lines in requirement coverage')
    if len(rows) != coverage['requirement_count']: errors.append('Coverage count mismatch')
    matrix = (root / 'requirements/feature-coverage-matrix.md').read_text(encoding='utf-8')
    for row in rows:
        if lines[row['source_line']-1].strip() != row['text']: errors.append(f'{row["id"]}: source text differs')
        if f'| {row["id"]} / L{row["source_line"]} |' not in matrix: errors.append(f'{row["id"]}: absent from rendered matrix')
        if not (root / 'features' / f'{row["feature"]}.md').exists(): errors.append(f'{row["id"]}: unknown feature')
        if not row.get('phases') or any(n not in range(1,9) for n in row['phases']): errors.append(f'{row["id"]}: invalid phases')

    manifest = json.loads((root / 'research/evidence/manifest.json').read_text(encoding='utf-8'))
    for item in manifest['files']:
        path = root / 'research/evidence' / item['file']
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != item['sha256']:
            errors.append(f'Evidence missing/modified: {item["file"]}')

    result = dict(status='PASS' if not errors else 'FAIL', markdown_files=len(markdown),
                  feature_documents=len(feature_paths), phase_documents=len(phase_paths),
                  requirement_rows=len(rows), internal_links_checked=link_count,
                  screenshots_verified=len(manifest['files']), errors=errors)
    print(json.dumps(result, indent=2))
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
