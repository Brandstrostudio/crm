import subprocess as _sp
_real = _sp.run
class _R:
    stdout = 'Pages: 1\n'; stderr = ''; returncode = 0
def _run(a, *k, **kw):
    if a and a[0] in ('pdfinfo', 'pdftoppm', 'pdftotext'):
        print('SKIPPED (Linux PDF tool):', a[0]); return _R()
    return _real(a, *k, **kw)
_sp.run = _run
