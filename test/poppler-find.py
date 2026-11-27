"""Exercise the same Poppler text search used by GLib PDF viewers."""
import ctypes as ffi
from ctypes.util import find_library
from pathlib import Path
import json
import sys

poppler = ffi.CDLL(find_library("poppler-glib") or "libpoppler-glib.so.8")
glib = ffi.CDLL(find_library("glib-2.0") or "libglib-2.0.so.0")
gobject = ffi.CDLL(find_library("gobject-2.0") or "libgobject-2.0.so.0")

poppler.poppler_document_new_from_file.argtypes = [ffi.c_char_p, ffi.c_char_p, ffi.c_void_p]
poppler.poppler_document_new_from_file.restype = ffi.c_void_p
poppler.poppler_document_get_page.argtypes = [ffi.c_void_p, ffi.c_int]
poppler.poppler_document_get_page.restype = ffi.c_void_p
poppler.poppler_page_find_text.argtypes = [ffi.c_void_p, ffi.c_char_p]
poppler.poppler_page_find_text.restype = ffi.c_void_p
poppler.poppler_rectangle_free.argtypes = [ffi.c_void_p]
glib.g_list_free_full.argtypes = [ffi.c_void_p, ffi.c_void_p]
gobject.g_object_unref.argtypes = [ffi.c_void_p]

document = poppler.poppler_document_new_from_file(Path(sys.argv[1]).resolve().as_uri().encode(), None, None)
if not document:
    sys.exit("Could not open the PDF in Poppler")
page = poppler.poppler_document_get_page(document, 0)
if not page:
    gobject.g_object_unref(document)
    sys.exit("Could not load the first PDF page in Poppler")

try:
    matches = []
    for query in sys.argv[2:]:
        rectangles = poppler.poppler_page_find_text(page, query.encode())
        matches.append(bool(rectangles))
        glib.g_list_free_full(rectangles, ffi.cast(poppler.poppler_rectangle_free, ffi.c_void_p))
    print(json.dumps(matches))
finally:
    gobject.g_object_unref(page)
    gobject.g_object_unref(document)
