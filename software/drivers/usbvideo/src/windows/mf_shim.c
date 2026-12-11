/* Media Foundation capture for usbvideo on Windows. Every call is made on a
 * thread that called nc_mf_thread_init. */
#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mfreadwrite.h>
#include <cfgmgr32.h>
#include <stdint.h>
#include <string.h>
/* After every other header: defines the DEVPKEYs here rather than linking them. */
#include <initguid.h>
#include <devpkey.h>

#define NC_MF_ID_MAX 512
#define NC_MF_NAME_MAX 256
/* The longest nc_mf_read waits for a frame. */
#define NC_MF_READ_WAIT_MS 100

struct nc_mf_device {
	char id[NC_MF_ID_MAX];
	char name[NC_MF_NAME_MAX];
};

struct nc_mf_format {
	uint32_t index;
	uint32_t fourcc;
	uint32_t width;
	uint32_t height;
	uint32_t fps_num;
	uint32_t fps_den;
};

struct nc_mf_frame {
	const uint8_t *data;
	uint32_t len;
	uint32_t width;
	uint32_t height;
	uint32_t fourcc;
};

/* What the source reader hands over for a read. It is counted apart from the
 * capture, as the reader can still call it while the capture closes. */
struct nc_mf_callback {
	IMFSourceReaderCallback iface;
	LONG refs;
	CRITICAL_SECTION lock;
	HANDLE ready;
	int has;
	HRESULT hr;
	DWORD flags;
	IMFSample *sample;
};

struct nc_mf_capture {
	IMFSourceReader *reader;
	IMFMediaSource *source;
	struct nc_mf_callback *callback;
	int pending;
	IMFMediaBuffer *buffer;
	BYTE *packed;
	DWORD packed_cap;
	uint32_t width;
	uint32_t height;
	uint32_t fourcc;
};

/* MF subtypes for FOURCC formats are the base GUID with the code in Data1. */
static const GUID nc_mf_base = {0, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71}};

/* 0, or a negative HRESULT with nothing to undo. Each 0 is paired with
 * nc_mf_thread_done on the same thread. */
int
nc_mf_thread_init(void)
{
	HRESULT hr = CoInitializeEx(NULL, COINIT_MULTITHREADED);

	if (FAILED(hr))
		return (int)hr;
	hr = MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET);
	if (FAILED(hr)) {
		CoUninitialize();
		return (int)hr;
	}
	return 0;
}

void
nc_mf_thread_done(void)
{
	MFShutdown();
	CoUninitialize();
}

/* The fourcc as its four bytes read big-endian, as usbvideo stores it. A
 * subtype that is not FOURCC-based (RGB24, RGB32 and the like) gives its
 * D3DFORMAT number, below any FOURCC, so a log can still name it; any other
 * subtype gives 0. */
static uint32_t
nc_mf_fourcc(const GUID *subtype)
{
	GUID g = *subtype;
	uint32_t d1 = (uint32_t)g.Data1;

	g.Data1 = 0;
	if (!IsEqualGUID(&g, &nc_mf_base))
		return 0;
	if (d1 < 0x20202020u)
		return d1;
	return (d1 & 0xffu) << 24 | ((d1 >> 8) & 0xffu) << 16 | ((d1 >> 16) & 0xffu) << 8 |
	    (d1 >> 24);
}

static void
nc_mf_utf8(const WCHAR *w, char *out, int cap)
{
	out[0] = '\0';
	if (w != NULL && WideCharToMultiByte(CP_UTF8, 0, w, -1, out, cap, NULL, NULL) == 0)
		out[0] = '\0';
}

static HRESULT
nc_mf_enum(IMFActivate ***devices, UINT32 *count)
{
	IMFAttributes *attrs = NULL;
	HRESULT hr = MFCreateAttributes(&attrs, 1);

	if (SUCCEEDED(hr))
		hr = IMFAttributes_SetGUID(attrs, &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE,
		    &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID);
	if (SUCCEEDED(hr))
		hr = MFEnumDeviceSources(attrs, devices, count);
	if (attrs != NULL)
		IMFAttributes_Release(attrs);
	return hr;
}

static void
nc_mf_release_all(IMFActivate **devices, UINT32 count)
{
	UINT32 i;

	for (i = 0; i < count; i++)
		IMFActivate_Release(devices[i]);
	CoTaskMemFree(devices);
}

/* Up to cap devices into out; the number found, or a negative HRESULT. */
int
nc_mf_list(struct nc_mf_device *out, int cap)
{
	IMFActivate **devices = NULL;
	UINT32 count = 0, i;
	int n = 0;
	HRESULT hr = nc_mf_enum(&devices, &count);

	if (FAILED(hr))
		return (int)hr;
	for (i = 0; i < count && n < cap; i++) {
		WCHAR *link = NULL, *name = NULL;
		UINT32 len;

		if (FAILED(IMFActivate_GetAllocatedString(devices[i],
		    &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK, &link, &len)))
			continue;
		(void)IMFActivate_GetAllocatedString(devices[i], &MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME,
		    &name, &len);
		nc_mf_utf8(link, out[n].id, NC_MF_ID_MAX);
		nc_mf_utf8(name, out[n].name, NC_MF_NAME_MAX);
		CoTaskMemFree(link);
		CoTaskMemFree(name);
		if (out[n].id[0] != '\0')
			n++;
	}
	nc_mf_release_all(devices, count);
	return n;
}

/* The device node behind a camera's symbolic link. */
static CONFIGRET
nc_mf_devnode(const char *id, DEVINST *dev)
{
	WCHAR link[NC_MF_ID_MAX], instance[MAX_DEVICE_ID_LEN];
	DEVPROPTYPE type;
	ULONG size = sizeof(instance);
	CONFIGRET cr;

	if (MultiByteToWideChar(CP_UTF8, 0, id, -1, link, NC_MF_ID_MAX) == 0)
		return CR_INVALID_DATA;
	cr = CM_Get_Device_Interface_PropertyW(link, &DEVPKEY_Device_InstanceId, &type,
	    (PBYTE)instance, &size, 0);
	if (cr == CR_SUCCESS && type != DEVPROP_TYPE_STRING)
		cr = CR_INVALID_DATA;
	if (cr == CR_SUCCESS)
		cr = CM_Locate_DevNodeW(dev, instance, CM_LOCATE_DEVNODE_NORMAL);
	return cr;
}

/* The camera's location paths, joined by '|', such as
 * PCIROOT(0)#PCI(0803)#PCI(0003)#USBROOT(0)#USB(1)#USB(4)#USB(3)#USBMI(0)|
 * ACPI(_SB_)#ACPI(PCI0)#ACPI(GPPC)#ACPI(XHC3)#ACPI(RHUB)#ACPI(PRT1)#USB(4)#...:
 * the USB controller and the ports up to it, which stay the same while the
 * camera stays in its port. 0, or a negative CONFIGRET. */
int
nc_mf_location(const char *id, char *out, int cap)
{
	WCHAR paths[2048];
	DEVPROPTYPE type;
	ULONG size = sizeof(paths) - 2 * sizeof(WCHAR);
	DEVINST dev;
	CONFIGRET cr = nc_mf_devnode(id, &dev);
	size_t i;

	out[0] = '\0';
	memset(paths, 0, sizeof(paths));
	if (cr == CR_SUCCESS)
		cr = CM_Get_DevNode_PropertyW(dev, &DEVPKEY_Device_LocationPaths, &type,
		    (PBYTE)paths, &size, 0);
	if (cr == CR_SUCCESS && type != DEVPROP_TYPE_STRING_LIST)
		cr = CR_INVALID_DATA;
	if (cr != CR_SUCCESS)
		return -(int)cr;
	/* A string list ends with two NULs, within paths as it was zeroed and
	 * size kept two short; each NUL before another string becomes '|'. */
	for (i = 0; !(paths[i] == L'\0' && paths[i + 1] == L'\0'); i++)
		if (paths[i] == L'\0')
			paths[i] = L'|';
	nc_mf_utf8(paths, out, cap);
	return 0;
}

/* Whether the camera behind a symbolic link is part of this computer, as a
 * laptop's built-in camera is: 1 yes, 0 no, or a negative CONFIGRET when it
 * cannot be told. Windows puts a device in the local machine container when
 * it is fixed to the computer; a camera plugged into a port gets its own. */
int
nc_mf_in_pc(const char *id)
{
	DEVPROPTYPE type;
	DEVPROP_BOOLEAN in_pc = DEVPROP_FALSE;
	ULONG size;
	DEVINST dev;
	CONFIGRET cr = nc_mf_devnode(id, &dev);

	size = sizeof(in_pc);
	if (cr == CR_SUCCESS)
		cr = CM_Get_DevNode_PropertyW(dev, &DEVPKEY_Device_InLocalMachineContainer, &type,
		    (PBYTE)&in_pc, &size, 0);
	if (cr == CR_SUCCESS && type != DEVPROP_TYPE_BOOLEAN)
		cr = CR_INVALID_DATA;
	if (cr != CR_SUCCESS)
		return -(int)cr;
	return in_pc != DEVPROP_FALSE;
}

static HRESULT
nc_mf_open_source(const char *id, IMFMediaSource **source)
{
	IMFActivate **devices = NULL;
	UINT32 count = 0, i;
	HRESULT hr = nc_mf_enum(&devices, &count);

	*source = NULL;
	if (FAILED(hr))
		return hr;
	hr = MF_E_NOT_FOUND;
	for (i = 0; i < count; i++) {
		WCHAR *link = NULL;
		UINT32 len;
		char utf8[NC_MF_ID_MAX];

		if (FAILED(IMFActivate_GetAllocatedString(devices[i],
		    &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK, &link, &len)))
			continue;
		nc_mf_utf8(link, utf8, NC_MF_ID_MAX);
		CoTaskMemFree(link);
		if (strcmp(utf8, id) == 0) {
			hr = IMFActivate_ActivateObject(devices[i], &IID_IMFMediaSource, (void **)source);
			break;
		}
	}
	nc_mf_release_all(devices, count);
	return hr;
}

static HRESULT STDMETHODCALLTYPE
nc_mf_cb_query(IMFSourceReaderCallback *iface, REFIID riid, void **out)
{
	if (!IsEqualIID(riid, &IID_IUnknown) && !IsEqualIID(riid, &IID_IMFSourceReaderCallback)) {
		*out = NULL;
		return E_NOINTERFACE;
	}
	*out = iface;
	IMFSourceReaderCallback_AddRef(iface);
	return S_OK;
}

static ULONG STDMETHODCALLTYPE
nc_mf_cb_addref(IMFSourceReaderCallback *iface)
{
	return (ULONG)InterlockedIncrement(&((struct nc_mf_callback *)iface)->refs);
}

static ULONG STDMETHODCALLTYPE
nc_mf_cb_release(IMFSourceReaderCallback *iface)
{
	struct nc_mf_callback *cb = (struct nc_mf_callback *)iface;
	LONG refs = InterlockedDecrement(&cb->refs);

	if (refs == 0) {
		if (cb->sample != NULL)
			IMFSample_Release(cb->sample);
		CloseHandle(cb->ready);
		DeleteCriticalSection(&cb->lock);
		CoTaskMemFree(cb);
	}
	return (ULONG)refs;
}

/* Called on a Media Foundation thread, once for each ReadSample. */
static HRESULT STDMETHODCALLTYPE
nc_mf_cb_sample(IMFSourceReaderCallback *iface, HRESULT hr, DWORD stream, DWORD flags,
    LONGLONG stamp, IMFSample *sample)
{
	struct nc_mf_callback *cb = (struct nc_mf_callback *)iface;
	IMFSample *old;

	(void)stream;
	(void)stamp;
	if (sample != NULL)
		IMFSample_AddRef(sample);
	EnterCriticalSection(&cb->lock);
	old = cb->sample;
	cb->sample = sample;
	cb->hr = hr;
	cb->flags = flags;
	cb->has = 1;
	LeaveCriticalSection(&cb->lock);
	if (old != NULL)
		IMFSample_Release(old);
	SetEvent(cb->ready);
	return S_OK;
}

static HRESULT STDMETHODCALLTYPE
nc_mf_cb_flush(IMFSourceReaderCallback *iface, DWORD stream)
{
	(void)iface;
	(void)stream;
	return S_OK;
}

static HRESULT STDMETHODCALLTYPE
nc_mf_cb_event(IMFSourceReaderCallback *iface, DWORD stream, IMFMediaEvent *event)
{
	(void)iface;
	(void)stream;
	(void)event;
	return S_OK;
}

static IMFSourceReaderCallbackVtbl nc_mf_cb_vtbl = {
	nc_mf_cb_query, nc_mf_cb_addref, nc_mf_cb_release,
	nc_mf_cb_sample, nc_mf_cb_flush, nc_mf_cb_event,
};

/* A callback with one reference, or NULL. */
static struct nc_mf_callback *
nc_mf_callback_new(void)
{
	struct nc_mf_callback *cb = CoTaskMemAlloc(sizeof(*cb));

	if (cb == NULL)
		return NULL;
	memset(cb, 0, sizeof(*cb));
	cb->ready = CreateEventW(NULL, FALSE, FALSE, NULL);
	if (cb->ready == NULL) {
		CoTaskMemFree(cb);
		return NULL;
	}
	cb->iface.lpVtbl = &nc_mf_cb_vtbl;
	cb->refs = 1;
	InitializeCriticalSection(&cb->lock);
	return cb;
}

/* With a callback the reader is asynchronous: ReadSample returns at once and
 * the callback gets the sample. A synchronous ReadSample cannot be ended from
 * another thread: after IMFMediaSource::Shutdown it stays blocked. */
static HRESULT
nc_mf_reader(IMFMediaSource *source, struct nc_mf_callback *cb, IMFSourceReader **reader)
{
	IMFAttributes *attrs = NULL;
	HRESULT hr = MFCreateAttributes(&attrs, 2);

	/* Native types only: no decoder or converter is put in front of the camera. */
	if (SUCCEEDED(hr))
		hr = IMFAttributes_SetUINT32(attrs, &MF_READWRITE_DISABLE_CONVERTERS, TRUE);
	if (SUCCEEDED(hr) && cb != NULL)
		hr = IMFAttributes_SetUnknown(attrs, &MF_SOURCE_READER_ASYNC_CALLBACK,
		    (IUnknown *)&cb->iface);
	if (SUCCEEDED(hr))
		hr = MFCreateSourceReaderFromMediaSource(source, attrs, reader);
	if (attrs != NULL)
		IMFAttributes_Release(attrs);
	return hr;
}

static void
nc_mf_describe(IMFMediaType *type, uint32_t index, struct nc_mf_format *f)
{
	GUID subtype;
	UINT64 packed;

	memset(f, 0, sizeof(*f));
	f->index = index;
	if (SUCCEEDED(IMFMediaType_GetGUID(type, &MF_MT_SUBTYPE, &subtype)))
		f->fourcc = nc_mf_fourcc(&subtype);
	/* MFGetAttributeSize and MFGetAttributeRatio are C++ only: both pack the
	 * pair as high and low 32 bits. */
	if (SUCCEEDED(IMFMediaType_GetUINT64(type, &MF_MT_FRAME_SIZE, &packed))) {
		f->width = (uint32_t)(packed >> 32);
		f->height = (uint32_t)packed;
	}
	if (SUCCEEDED(IMFMediaType_GetUINT64(type, &MF_MT_FRAME_RATE, &packed))) {
		f->fps_num = (uint32_t)(packed >> 32);
		f->fps_den = (uint32_t)packed;
	}
}

/* Up to cap native formats of the camera into out; the number found, or a
 * negative HRESULT. index is the native type index nc_mf_open takes. */
int
nc_mf_formats(const char *id, struct nc_mf_format *out, int cap)
{
	IMFMediaSource *source = NULL;
	IMFSourceReader *reader = NULL;
	DWORD i;
	int n = 0;
	HRESULT hr = nc_mf_open_source(id, &source);

	if (SUCCEEDED(hr))
		hr = nc_mf_reader(source, NULL, &reader);
	for (i = 0; SUCCEEDED(hr) && n < cap; i++) {
		IMFMediaType *type = NULL;

		hr = IMFSourceReader_GetNativeMediaType(reader,
		    (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, i, &type);
		if (hr == MF_E_NO_MORE_TYPES) {
			hr = S_OK;
			break;
		}
		if (SUCCEEDED(hr)) {
			nc_mf_describe(type, (uint32_t)i, &out[n++]);
			IMFMediaType_Release(type);
		}
	}
	if (reader != NULL)
		IMFSourceReader_Release(reader);
	if (source != NULL) {
		IMFMediaSource_Shutdown(source);
		IMFMediaSource_Release(source);
	}
	return FAILED(hr) ? (int)hr : n;
}

static void
nc_mf_unlock(struct nc_mf_capture *c)
{
	if (c->buffer != NULL) {
		IMFMediaBuffer_Unlock(c->buffer);
		IMFMediaBuffer_Release(c->buffer);
		c->buffer = NULL;
	}
}

void
nc_mf_close(struct nc_mf_capture *c)
{
	if (c == NULL)
		return;
	nc_mf_unlock(c);
	CoTaskMemFree(c->packed);
	if (c->reader != NULL)
		IMFSourceReader_Release(c->reader);
	if (c->source != NULL) {
		IMFMediaSource_Shutdown(c->source);
		IMFMediaSource_Release(c->source);
	}
	/* The reader holds the callback for as long as it can still call it,
	 * as for a read that was pending. */
	if (c->callback != NULL)
		IMFSourceReaderCallback_Release(&c->callback->iface);
	CoTaskMemFree(c);
}

/* Opens the camera at native type index; NULL with *err set on failure. */
struct nc_mf_capture *
nc_mf_open(const char *id, uint32_t index, int *err)
{
	struct nc_mf_capture *c = CoTaskMemAlloc(sizeof(*c));
	IMFMediaType *type = NULL;
	struct nc_mf_format f;
	HRESULT hr;

	if (c == NULL) {
		*err = (int)E_OUTOFMEMORY;
		return NULL;
	}
	memset(c, 0, sizeof(*c));
	hr = nc_mf_open_source(id, &c->source);
	if (SUCCEEDED(hr) && (c->callback = nc_mf_callback_new()) == NULL)
		hr = E_OUTOFMEMORY;
	if (SUCCEEDED(hr))
		hr = nc_mf_reader(c->source, c->callback, &c->reader);
	if (SUCCEEDED(hr))
		hr = IMFSourceReader_GetNativeMediaType(c->reader,
		    (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, index, &type);
	if (SUCCEEDED(hr))
		hr = IMFSourceReader_SetCurrentMediaType(c->reader,
		    (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, NULL, type);
	if (SUCCEEDED(hr)) {
		nc_mf_describe(type, index, &f);
		c->width = f.width;
		c->height = f.height;
		c->fourcc = f.fourcc;
	}
	if (type != NULL)
		IMFMediaType_Release(type);
	if (FAILED(hr)) {
		*err = (int)hr;
		nc_mf_close(c);
		return NULL;
	}
	*err = 0;
	return c;
}

/* A 2D buffer's rows can be padded, and a planar format's planes follow the
 * padded rows; ContiguousCopyTo writes the frame packed. */
static HRESULT
nc_mf_pack(struct nc_mf_capture *c, IMF2DBuffer *b, struct nc_mf_frame *frame)
{
	DWORD len = 0;
	HRESULT hr = IMF2DBuffer_GetContiguousLength(b, &len);

	if (SUCCEEDED(hr) && len > c->packed_cap) {
		BYTE *p = CoTaskMemRealloc(c->packed, len);

		if (p == NULL)
			return E_OUTOFMEMORY;
		c->packed = p;
		c->packed_cap = len;
	}
	if (SUCCEEDED(hr))
		hr = IMF2DBuffer_ContiguousCopyTo(b, c->packed, len);
	if (SUCCEEDED(hr)) {
		frame->data = c->packed;
		frame->len = (uint32_t)len;
	}
	return hr;
}

/* Waits up to NC_MF_READ_WAIT_MS for the next frame, so the caller can look
 * at its stop flags in between. 0 with *frame valid until the next call or
 * nc_mf_close, 1 for no frame yet or a gap without one, or a negative
 * HRESULT; the end of the stream is MF_E_END_OF_STREAM, and a format the
 * source switched to is MF_E_INVALIDMEDIATYPE, as the frame size would no
 * longer hold. */
int
nc_mf_read(struct nc_mf_capture *c, struct nc_mf_frame *frame)
{
	struct nc_mf_callback *cb = c->callback;
	IMFSample *sample = NULL;
	IMF2DBuffer *b2 = NULL;
	DWORD flags = 0;
	BYTE *data = NULL;
	DWORD max = 0, len = 0;
	HRESULT hr;

	nc_mf_unlock(c);
	if (!c->pending) {
		hr = IMFSourceReader_ReadSample(c->reader,
		    (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, NULL, NULL, NULL, NULL);
		if (FAILED(hr))
			return (int)hr;
		c->pending = 1;
	}
	if (WaitForSingleObject(cb->ready, NC_MF_READ_WAIT_MS) != WAIT_OBJECT_0)
		return 1;
	EnterCriticalSection(&cb->lock);
	if (!cb->has) {
		LeaveCriticalSection(&cb->lock);
		return 1;
	}
	cb->has = 0;
	hr = cb->hr;
	flags = cb->flags;
	sample = cb->sample;
	cb->sample = NULL;
	LeaveCriticalSection(&cb->lock);
	c->pending = 0;
	if (FAILED(hr)) {
		if (sample != NULL)
			IMFSample_Release(sample);
		return (int)hr;
	}
	if (flags & (MF_SOURCE_READERF_ENDOFSTREAM | MF_SOURCE_READERF_ERROR |
	    MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED | MF_SOURCE_READERF_NATIVEMEDIATYPECHANGED)) {
		if (sample != NULL)
			IMFSample_Release(sample);
		return (int)((flags & (MF_SOURCE_READERF_ENDOFSTREAM | MF_SOURCE_READERF_ERROR)) ?
		    MF_E_END_OF_STREAM : MF_E_INVALIDMEDIATYPE);
	}
	if (sample == NULL)
		return 1;
	hr = IMFSample_ConvertToContiguousBuffer(sample, &c->buffer);
	IMFSample_Release(sample);
	if (FAILED(hr))
		return (int)hr;
	frame->width = c->width;
	frame->height = c->height;
	frame->fourcc = c->fourcc;
	if (SUCCEEDED(IMFMediaBuffer_QueryInterface(c->buffer, &IID_IMF2DBuffer, (void **)&b2))) {
		hr = nc_mf_pack(c, b2, frame);
		IMF2DBuffer_Release(b2);
		IMFMediaBuffer_Release(c->buffer);
		c->buffer = NULL;
		return FAILED(hr) ? (int)hr : 0;
	}
	hr = IMFMediaBuffer_Lock(c->buffer, &data, &max, &len);
	if (FAILED(hr)) {
		IMFMediaBuffer_Release(c->buffer);
		c->buffer = NULL;
		return (int)hr;
	}
	frame->data = data;
	frame->len = (uint32_t)len;
	return 0;
}
