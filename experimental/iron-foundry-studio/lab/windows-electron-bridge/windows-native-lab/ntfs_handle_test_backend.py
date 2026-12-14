"""Unshipped Windows x64 atomic rename conformance, fixed synthetic data only.
No app connection, chooser, user path, private file or input arguments.
"""
import contextlib
import ctypes
from ctypes import wintypes as W
import hashlib
import json
import ntpath
from pathlib import Path
import re
import struct
import sys
import tempfile
import uuid

FIXED_SHA = 'cca5108b81c45d44f618670e8a72a248af28353e343bfb52aa4907270bfd9582'
CONNECTED_SHA = '5e15be9ff820f62663844c57740c2746d7e472b1b36acacc8b2cc5b9fa30aba4'
EXISTING = {80, 183}  # ERROR_FILE_EXISTS / ERROR_ALREADY_EXISTS


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def parts(value):
    drive, tail = ntpath.splitdrive(value)
    need(bool(re.fullmatch('[A-Za-z]:', drive)) and tail.startswith('\\') and
         len(value) < 220 and '/' not in value, 'only short absolute local DOS paths')
    segments = tail[1:].split('\\')
    need(all(name not in ('', '.', '..') and not name.endswith(('.', ' ')) and
             not re.search(r'[\x00-\x1f:*?"<>|]', name) and
             not re.fullmatch(r'(CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM[0-9¹²³]|LPT[0-9¹²³])',
                              name.split('.')[0], re.I) for name in segments),
         'noncanonical or reserved path component')
    return drive+'\\', segments


def exact_handle_name(name, observed):
    expected='\\\\?\\'+name
    # A drive volume root can be rendered with or without the final '\'.
    # Recognize only that exact root spelling; never trim a descendant,
    # expand a DOS short name or accept a different device/volume.
    if len(name)==3 and name[0].isascii() and name[0].isalpha() and name[1:]==':\\':
        if observed.casefold()==expected[:-1].casefold():
            return True
    return observed.casefold()==expected.casefold()


def synthetic():
    a,b=0,14
    p=[(a,0,0),(b,0,0),(b,10,0),(a,10,0),(a,0,10),(b,0,10),(b,10,10),(a,10,10)]
    faces=[(0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),
           (1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)]
    return bytes(80)+struct.pack('<I',12)+b''.join(struct.pack('<12fH',0,0,0,*p[i],*p[j],*p[k],0)
                                                  for i,j,k in faces)


def make_native():
    k=ctypes.WinDLL('kernel32',use_last_error=True)
    L=W.LPCWSTR; D=W.DWORD; H=W.HANDLE; B=W.BOOL; P=ctypes.c_void_p
    pd=ctypes.POINTER(D)
    signatures={
        'CreateFileW':(H,L,D,D,P,D,D,H),
        'CloseHandle':(B,H),
        'GetDriveTypeW':(D,L),
        'QueryDosDeviceW':(D,L,W.LPWSTR,D),
        'GetVolumeInformationW':(B,L,W.LPWSTR,D,pd,pd,pd,W.LPWSTR,D),
        'GetFinalPathNameByHandleW':(D,H,W.LPWSTR,D,D),
        'GetFileInformationByHandleEx':(B,H,ctypes.c_int,P,D),
        'SetFileInformationByHandle':(B,H,ctypes.c_int,P,D),
        'SetFilePointerEx':(B,H,ctypes.c_longlong,P,D),
        'WriteFile':(B,H,P,D,pd,P),
        'ReadFile':(B,H,P,D,pd,P),
        'FlushFileBuffers':(B,H),
    }
    for name,(returns,*args) in signatures.items():
        fn=getattr(k,name)
        fn.restype=returns
        fn.argtypes=args

    class RenameInfo(ctypes.Structure):
        _fields_=[('replace',D),('root',H),('byte_length',D),('first_char',W.WCHAR)]

    class AttrTag(ctypes.Structure):
        _fields_=[('attrs',D),('tag',D)]

    def checked(ok):
        if not ok:
            raise ctypes.WinError(ctypes.get_last_error())

    def checked_handle(h):
        checked(h and h!=P(-1).value)
        return h

    def assert_path(h, name):
        buf=ctypes.create_unicode_buffer(1024)
        n=k.GetFinalPathNameByHandleW(h,buf,len(buf),0)
        checked(0<n<len(buf))
        shape='DOS' if re.fullmatch(r'\\\\\?\\[A-Za-z]:.*',buf.value) else 'not-DOS'
        depth=len([piece for piece in ntpath.splitdrive(name)[1].split('\\') if piece])
        need(exact_handle_name(name,buf.value),
             f'changed or aliased local path (depth={depth}, returned={shape}, lengths={len(name)+4}/{n})')

    def pin_folder(stack, folder):
        drive,dirs=parts(folder)
        need(k.GetDriveTypeW(drive)==3,'local fixed drive required')
        device=ctypes.create_unicode_buffer(1024)
        checked(k.QueryDosDeviceW(drive[:2],device,len(device)))
        need(re.fullmatch(r'\\Device\\HarddiskVolume\d+',device.value,re.I),'nonstandard drive mapping')
        fs_name=ctypes.create_unicode_buffer(64)
        checked(k.GetVolumeInformationW(drive,None,0,None,None,None,fs_name,len(fs_name)))
        need(fs_name.value=='NTFS','local NTFS required')
        name=drive
        pinned=[]
        for d in [None]+dirs:
            if d is not None:
                name=ntpath.join(name,d)
            # Read attributes only. Not sharing delete pins each path component;
            # OPEN_REPARSE_POINT ensures an ancestor cannot be a junction.
            h=checked_handle(k.CreateFileW(name,0x80,1|2,None,3,0x02200000,None))
            stack.callback(k.CloseHandle,h)
            # Check before opening any descendant; do not even traverse a
            # previously unverified ancestor in this disposable experiment.
            validate_pins([(h,name)])
            pinned.append((h,name))
        return pinned

    def validate_pins(pinned):
        for h,name in pinned:
            tag=AttrTag()
            checked(k.GetFileInformationByHandleEx(h,9,ctypes.byref(tag),ctypes.sizeof(tag)))
            need((tag.attrs&0x10) and not (tag.attrs&0x400),'directory reparse or alias refused')
            assert_path(h,name)

    def save_synthetic(destination, checksum=FIXED_SHA, cancelled=False, before_commit=None, joined_bytes=None):
        drive,components=parts(destination)
        need(components[-1].lower().endswith('.stl') and len(components)>1,'test STL destination required')
        folder=ntpath.dirname(destination)
        data=synthetic() if joined_bytes is None else joined_bytes
        needed_bytes,needed_sha=(684,FIXED_SHA) if joined_bytes is None else (3084,CONNECTED_SHA)
        need(len(data)==needed_bytes and hashlib.sha256(data).hexdigest()==needed_sha,'fixed test bytes changed')
        with contextlib.ExitStack() as folders:
            pinned=pin_folder(folders,folder)
            tmp=ntpath.join(folder,'.ifs-atomic-'+uuid.uuid4().hex+'.partial')
            h=checked_handle(k.CreateFileW(tmp,0xc0010000,0,None,1,0x00200080,None))
            committed=False
            try:
                assert_path(h,tmp)
                n=D(0)
                checked(k.WriteFile(h,data,len(data),ctypes.byref(n),None))
                need(n.value==len(data),'short write')
                checked(k.FlushFileBuffers(h))
                checked(k.SetFilePointerEx(h,0,None,0))
                buffer=ctypes.create_string_buffer(len(data)+1)
                checked(k.ReadFile(h,buffer,len(buffer),ctypes.byref(n),None))
                need(n.value==len(data) and hashlib.sha256(buffer.raw[:n.value]).hexdigest()==checksum,
                     'checksum failed')
                if cancelled:
                    return False
                if before_commit:
                    before_commit()
                validate_pins(pinned)
                # Keep the verified temp handle open. The absolute target path
                # resolves through held parent handles, none sharing DELETE.
                encoded=('\\\\?\\'+destination).encode('utf-16-le')
                memory=ctypes.create_string_buffer(ctypes.sizeof(RenameInfo)+len(encoded)+2)
                request=RenameInfo.from_buffer(memory)
                request.replace=0
                request.root=None
                request.byte_length=len(encoded)
                ctypes.memmove(ctypes.addressof(memory)+RenameInfo.first_char.offset,encoded,len(encoded))
                checked(k.SetFileInformationByHandle(h,3,memory,len(memory)))
                committed=True
                return True
            finally:
                deleted=True
                if not committed:
                    flag=ctypes.c_ubyte(1)
                    deleted=k.SetFileInformationByHandle(h,4,ctypes.byref(flag),ctypes.sizeof(flag))
                k.CloseHandle(h)
                need(deleted,'cleanup failed')
    return save_synthetic


def conformance():
    need(sys.platform=='win32' and ctypes.sizeof(ctypes.c_void_p)==8 and len(sys.argv)==1,
         'No arguments; Windows x64 synthetic test only')
    save=make_native()
    confirmed=[]
    for invalid in ('\\\\server\\share\\file.stl','\\\\?\\C:\\tmp\\file.stl','C:relative.stl',
                    'C:\\foo\\..\\file.stl','C:\\test\\copy.stl:stream','C:\\temp\\AUX.stl'):
        try:parts(invalid)
        except ValueError:pass
        else:raise AssertionError('invalid path accepted')
    confirmed.append('UNC, device, drive-relative, traversal, ADS and reserved names refused')
    # The synthetic harness chooses its own temp root. Expand any configured
    # runner TEMP short name BEFORE generating the test directory; chooser
    # destinations are still passed through unchanged to the strict matcher.
    fixture_parent=Path(tempfile.gettempdir()).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='ifs-win-rename-test-',dir=fixture_parent) as root:
        directory=Path(root)
        exact=directory/'new.stl'
        need(save(str(exact)) and exact.read_bytes()==synthetic(),'save did not preserve exact bytes')
        confirmed.append('verified open handle atomically published exact synthetic STL')
        victim=directory/'occupied.stl'
        victim.write_bytes(b'do not overwrite')
        stale=directory/'late.stl'
        for target, hook in ((victim,None),(stale,lambda:stale.write_bytes(b'do not overwrite'))):
            try:save(str(target),before_commit=hook)
            except OSError as err:need(err.winerror in EXISTING, 'wrong occupied-target failure')
            else:raise AssertionError('overwrote occupied destination')
            need(target.read_bytes()==b'do not overwrite','old bytes changed')
        confirmed.append('existing and late-arriving destinations unchanged')
        bad=directory/'bad.stl'
        try:save(str(bad),checksum='0'*64)
        except ValueError as err:need(str(err)=='checksum failed','wrong mismatch error')
        else:raise AssertionError('checksum not required')
        cancelled=directory/'cancelled.stl'
        need(not save(str(cancelled),cancelled=True),'cancelled claim')
        need(not bad.exists() and not cancelled.exists() and not list(directory.glob('*.partial')),
             'failed operation left a partial or final file')
        confirmed.append('checksum failure and cancel delete partial file by handle')
        try:
            link=directory/'redirect'
            host=directory/'real'
            host.mkdir()
            link.symlink_to(host,target_is_directory=True)
        except OSError:
            reparse='SKIP: creating a test symlink requires runner privileges'
        else:
            try:save(str(link/'blocked.stl'))
            except (OSError,ValueError):pass
            else:raise AssertionError('reparse path accepted')
            need(not list(host.iterdir()),'redirect left data')
            reparse='PASS'
    print(json.dumps({'Windows NTFS synthetic only':True,'sha256':FIXED_SHA,'checks':confirmed,
                      'reparse_test':reparse,'chooser_tested':False,'print_qualified':False},indent=2))


if __name__=='__main__':
    conformance()
