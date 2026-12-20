/* HIKMICRO thermal camera on Windows. The camera stays on Windows' own UVC
 * driver: frames come through Media Foundation, the extension unit through
 * the kernel-streaming property interface of the same media source, and the
 * USB descriptors from the hub the camera is plugged into. Calls that take a
 * capture or an extension unit are made on a thread that called
 * nc_hik_thread_init. */
#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winioctl.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mfreadwrite.h>
#include <cfgmgr32.h>
#include <ks.h>
#include <usbioctl.h>
#include <stdint.h>
#include <string.h>
/* After every other header: defines the DEVPKEYs here rather than linking them. */
#include <initguid.h>
#include <devpkey.h>

#define NC_HIK_ID_MAX 512
#define NC_HIK_NAME_MAX 256
#define NC_HIK_INSTANCE_MAX 256
#define NC_HIK_LOCATION_MAX 2048
/* The longest nc_hik_read waits for a frame. */
#define NC_HIK_READ_WAIT_MS 100

#define NC_KSPROPERTY_TYPE_GET 0x00000001
#define NC_KSPROPERTY_TYPE_SET 0x00000002
#define NC_KSPROPERTY_TYPE_SETSUPPORT 0x00000100
#define NC_KSPROPERTY_TYPE_TOPOLOGY 0x10000000

/* Declared here rather than taken from ksproxy.h and vidcap.h, which are
 * written for C++ and DirectShow. */
DEFINE_GUID(NC_IID_IKsControl, 0x28f54685, 0x06fd, 0x11d2, 0xb2, 0x7a, 0x00, 0xa0, 0xc9, 0x22,
    0x31, 0x96);
DEFINE_GUID(NC_IID_IKsTopologyInfo, 0x720d4ac0, 0x7533, 0x11d0, 0xa5, 0xd6, 0x28, 0xdb, 0x04,
    0xc1, 0x00, 0x00);
DEFINE_GUID(NC_KSNODETYPE_DEV_SPECIFIC, 0x941c7ac0, 0xc559, 0x11d0, 0x8a, 0x2b, 0x00, 0xa0,
    0xc9, 0x25, 0x5a, 0xc1);
DEFINE_GUID(NC_GUID_DEVINTERFACE_USB_HUB, 0xf18a0e88, 0xc30c, 0x11d0, 0x88, 0x15, 0x00, 0xa0,
    0xc9, 0x06, 0xbe, 0xd8);

typedef struct nc_ks_control nc_ks_control;
struct nc_ks_control_vtbl {
	HRESULT(STDMETHODCALLTYPE *QueryInterface)(nc_ks_control *, REFIID, void **);
	ULONG(STDMETHODCALLTYPE *AddRef)(nc_ks_control *);
	ULONG(STDMETHODCALLTYPE *Release)(nc_ks_control *);
	HRESULT(STDMETHODCALLTYPE *KsProperty)(nc_ks_control *, PKSPROPERTY, ULONG, LPVOID, ULONG,
	    ULONG *);
	HRESULT(STDMETHODCALLTYPE *KsMethod)(nc_ks_control *, PKSMETHOD, ULONG, LPVOID, ULONG,
	    ULONG *);
	HRESULT(STDMETHODCALLTYPE *KsEvent)(nc_ks_control *, PKSEVENT, ULONG, LPVOID, ULONG,
	    ULONG *);
};
struct nc_ks_control {
	const struct nc_ks_control_vtbl *lpVtbl;
};

typedef struct nc_ks_topology nc_ks_topology;
struct nc_ks_topology_vtbl {
	HRESULT(STDMETHODCALLTYPE *QueryInterface)(nc_ks_topology *, REFIID, void **);
	ULONG(STDMETHODCALLTYPE *AddRef)(nc_ks_topology *);
	ULONG(STDMETHODCALLTYPE *Release)(nc_ks_topology *);
	HRESULT(STDMETHODCALLTYPE *get_NumCategories)(nc_ks_topology *, DWORD *);
	HRESULT(STDMETHODCALLTYPE *get_Category)(nc_ks_topology *, DWORD, GUID *);
	HRESULT(STDMETHODCALLTYPE *get_NumConnections)(nc_ks_topology *, DWORD *);
	HRESULT(STDMETHODCALLTYPE *get_ConnectionInfo)(nc_ks_topology *, DWORD, void *);
	HRESULT(STDMETHODCALLTYPE *get_NodeName)(nc_ks_topology *, DWORD, WCHAR *, DWORD, DWORD *);
	HRESULT(STDMETHODCALLTYPE *get_NumNodes)(nc_ks_topology *, DWORD *);
	HRESULT(STDMETHODCALLTYPE *get_NodeType)(nc_ks_topology *, DWORD, GUID *);
	HRESULT(STDMETHODCALLTYPE *CreateNodeInstance)(nc_ks_topology *, DWORD, REFIID, void **);
};
struct nc_ks_topology {
	const struct nc_ks_topology_vtbl *lpVtbl;
};

struct nc_hik_device {
	char id[NC_HIK_ID_MAX];
	char name[NC_HIK_NAME_MAX];
};

/* The USB device behind a camera's video interface. */
struct nc_hik_usb {
	char instance[NC_HIK_INSTANCE_MAX];
	char hub[NC_HIK_INSTANCE_MAX];
	char locations[NC_HIK_LOCATION_MAX];
	uint32_t port;
};

struct nc_hik_format {
	uint32_t index;
	uint32_t fourcc;
	uint32_t width;
	uint32_t height;
	uint32_t fps_num;
	uint32_t fps_den;
};

struct nc_hik_frame {
	const uint8_t *data;
	uint32_t len;
};

struct nc_hik_xu {
	IMFMediaSource *source;
	nc_ks_control *ks;
	GUID set;
	ULONG node;
};

/* Counted apart from the capture: the reader can still call it while the capture closes. */
struct nc_hik_callback {
	IMFSourceReaderCallback iface;
	LONG refs;
	CRITICAL_SECTION lock;
	HANDLE ready;
	int has;
	HRESULT hr;
	DWORD flags;
	IMFSample *sample;
};

struct nc_hik_capture {
	IMFSourceReader *reader;
	IMFMediaSource *source;
	struct nc_hik_callback *callback;
	int pending;
	IMFMediaBuffer *buffer;
	BYTE *packed;
	DWORD packed_cap;
};

/* MF subtypes for FOURCC formats are the base GUID with the code in Data1. */
static const GUID nc_hik_base = {0, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b,
    0x71}};

/* 0, or a negative HRESULT with nothing to undo. Each 0 is paired with
 * nc_hik_thread_done on the same thread. */
int
nc_hik_thread_init(void)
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
nc_hik_thread_done(void)
{
	MFShutdown();
	CoUninitialize();
}

static void
nc_hik_utf8(const WCHAR *w, char *out, int cap)
{
	out[0] = '\0';
	if (w != NULL && WideCharToMultiByte(CP_UTF8, 0, w, -1, out, cap, NULL, NULL) == 0)
		out[0] = '\0';
}

/* The fourcc read big-endian, or 0 for a subtype that is not FOURCC-based. */
static uint32_t
nc_hik_fourcc(const GUID *subtype)
{
	GUID g = *subtype;
	uint32_t d1 = (uint32_t)g.Data1;

	g.Data1 = 0;
	if (!IsEqualGUID(&g, &nc_hik_base) || d1 < 0x20202020u)
		return 0;
	return (d1 & 0xffu) << 24 | ((d1 >> 8) & 0xffu) << 16 | ((d1 >> 16) & 0xffu) << 8 |
	    (d1 >> 24);
}

static HRESULT
nc_hik_enum(IMFActivate ***devices, UINT32 *count)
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
nc_hik_release_all(IMFActivate **devices, UINT32 count)
{
	UINT32 i;

	for (i = 0; i < count; i++)
		IMFActivate_Release(devices[i]);
	CoTaskMemFree(devices);
}

/* Up to cap video capture devices into out; the number found, or a negative HRESULT. */
int
nc_hik_list(struct nc_hik_device *out, int cap)
{
	IMFActivate **devices = NULL;
	UINT32 count = 0, i;
	int n = 0;
	HRESULT hr = nc_hik_enum(&devices, &count);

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
		nc_hik_utf8(link, out[n].id, NC_HIK_ID_MAX);
		nc_hik_utf8(name, out[n].name, NC_HIK_NAME_MAX);
		CoTaskMemFree(link);
		CoTaskMemFree(name);
		if (out[n].id[0] != '\0')
			n++;
	}
	nc_hik_release_all(devices, count);
	return n;
}

static CONFIGRET
nc_hik_instance(DEVINST dev, WCHAR *out, ULONG cap)
{
	return CM_Get_Device_IDW(dev, out, cap, 0);
}

/* The devnode of the USB device behind a video interface link: the interface's
 * own node, or for a composite device its parent. */
static CONFIGRET
nc_hik_usb_devnode(const char *link, DEVINST *dev)
{
	WCHAR wlink[NC_HIK_ID_MAX], instance[MAX_DEVICE_ID_LEN];
	DEVPROPTYPE type;
	ULONG size = sizeof(instance);
	CONFIGRET cr;

	if (MultiByteToWideChar(CP_UTF8, 0, link, -1, wlink, NC_HIK_ID_MAX) == 0)
		return CR_INVALID_DATA;
	cr = CM_Get_Device_Interface_PropertyW(wlink, &DEVPKEY_Device_InstanceId, &type,
	    (PBYTE)instance, &size, 0);
	if (cr == CR_SUCCESS && type != DEVPROP_TYPE_STRING)
		cr = CR_INVALID_DATA;
	if (cr == CR_SUCCESS)
		cr = CM_Locate_DevNodeW(dev, instance, CM_LOCATE_DEVNODE_NORMAL);
	/* USB\VID_2BDF&PID_0102&MI_00\... is one function of USB\VID_2BDF&PID_0102\<serial>. */
	if (cr == CR_SUCCESS && wcsstr(instance, L"&MI_") != NULL)
		cr = CM_Get_Parent(dev, *dev, 0);
	return cr;
}

static void
nc_hik_join_list(WCHAR *list, size_t len)
{
	size_t i;

	/* A string list ends with two NULs, within list as it was zeroed and
	 * the read kept two short; each NUL before another string becomes '|'. */
	for (i = 0; i + 1 < len && !(list[i] == L'\0' && list[i + 1] == L'\0'); i++)
		if (list[i] == L'\0')
			list[i] = L'|';
}

/* 0, or a negative CONFIGRET. */
int
nc_hik_usb_device(const char *link, struct nc_hik_usb *out)
{
	WCHAR text[NC_HIK_LOCATION_MAX];
	DEVPROPTYPE type;
	ULONG size, port = 0;
	DEVINST dev, hub;
	CONFIGRET cr = nc_hik_usb_devnode(link, &dev);

	memset(out, 0, sizeof(*out));
	if (cr == CR_SUCCESS)
		cr = nc_hik_instance(dev, text, NC_HIK_INSTANCE_MAX);
	if (cr != CR_SUCCESS)
		return -(int)cr;
	nc_hik_utf8(text, out->instance, NC_HIK_INSTANCE_MAX);
	size = sizeof(port);
	if (CM_Get_DevNode_PropertyW(dev, &DEVPKEY_Device_Address, &type, (PBYTE)&port, &size,
	    0) == CR_SUCCESS && type == DEVPROP_TYPE_UINT32)
		out->port = port;
	if (CM_Get_Parent(&hub, dev, 0) == CR_SUCCESS &&
	    nc_hik_instance(hub, text, NC_HIK_INSTANCE_MAX) == CR_SUCCESS)
		nc_hik_utf8(text, out->hub, NC_HIK_INSTANCE_MAX);
	memset(text, 0, sizeof(text));
	size = sizeof(text) - 2 * sizeof(WCHAR);
	if (CM_Get_DevNode_PropertyW(dev, &DEVPKEY_Device_LocationPaths, &type, (PBYTE)text, &size,
	    0) == CR_SUCCESS && type == DEVPROP_TYPE_STRING_LIST) {
		nc_hik_join_list(text, NC_HIK_LOCATION_MAX);
		nc_hik_utf8(text, out->locations, NC_HIK_LOCATION_MAX);
	}
	return 0;
}

/* The hub the camera is plugged into, opened for its IOCTLs, and the port. */
static HANDLE
nc_hik_open_hub(const char *link, ULONG *port, DWORD *err)
{
	WCHAR instance[MAX_DEVICE_ID_LEN], *paths = NULL;
	DEVPROPTYPE type;
	ULONG size = sizeof(*port), len = 0;
	DEVINST dev, hub;
	HANDLE h = INVALID_HANDLE_VALUE;
	CONFIGRET cr = nc_hik_usb_devnode(link, &dev);

	*port = 0;
	if (cr == CR_SUCCESS)
		cr = CM_Get_DevNode_PropertyW(dev, &DEVPKEY_Device_Address, &type, (PBYTE)port,
		    &size, 0);
	if (cr == CR_SUCCESS && type != DEVPROP_TYPE_UINT32)
		cr = CR_INVALID_DATA;
	if (cr == CR_SUCCESS)
		cr = CM_Get_Parent(&hub, dev, 0);
	if (cr == CR_SUCCESS)
		cr = nc_hik_instance(hub, instance, MAX_DEVICE_ID_LEN);
	if (cr == CR_SUCCESS)
		cr = CM_Get_Device_Interface_List_SizeW(&len, (LPGUID)&NC_GUID_DEVINTERFACE_USB_HUB,
		    instance, CM_GET_DEVICE_INTERFACE_LIST_PRESENT);
	if (cr == CR_SUCCESS && len <= 1)
		cr = CR_NO_SUCH_DEVICE_INTERFACE;
	if (cr == CR_SUCCESS && (paths = CoTaskMemAlloc(len * sizeof(WCHAR))) == NULL)
		cr = CR_OUT_OF_MEMORY;
	if (cr == CR_SUCCESS)
		cr = CM_Get_Device_Interface_ListW((LPGUID)&NC_GUID_DEVINTERFACE_USB_HUB, instance,
		    paths, len, CM_GET_DEVICE_INTERFACE_LIST_PRESENT);
	if (cr == CR_SUCCESS) {
		h = CreateFileW(paths, GENERIC_WRITE, FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
		*err = h == INVALID_HANDLE_VALUE ? GetLastError() : 0;
	} else {
		*err = 0x20000000u | (DWORD)cr;
	}
	CoTaskMemFree(paths);
	return h;
}

/* The 18-byte device descriptor; its length, or a negative error: a Win32
 * error, or a CONFIGRET with bit 29 set. */
int
nc_hik_device_descriptor(const char *link, uint8_t *out, int cap)
{
	USB_NODE_CONNECTION_INFORMATION_EX info;
	DWORD got = 0, err = 0;
	ULONG port;
	HANDLE h = nc_hik_open_hub(link, &port, &err);
	int n;

	if (h == INVALID_HANDLE_VALUE)
		return -(int)err;
	memset(&info, 0, sizeof(info));
	info.ConnectionIndex = port;
	if (!DeviceIoControl(h, IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX, &info,
	    sizeof(info), &info, sizeof(info), &got, NULL)) {
		err = GetLastError();
		CloseHandle(h);
		return -(int)err;
	}
	CloseHandle(h);
	n = (int)sizeof(info.DeviceDescriptor) < cap ? (int)sizeof(info.DeviceDescriptor) : cap;
	memcpy(out, &info.DeviceDescriptor, (size_t)n);
	return n;
}

/* A GET_DESCRIPTOR the hub sends to the camera; the bytes read, or a negative
 * error as for nc_hik_device_descriptor. */
int
nc_hik_descriptor(const char *link, uint8_t type, uint8_t index, uint16_t lang, uint8_t *out,
    int cap)
{
	USB_DESCRIPTOR_REQUEST *req;
	DWORD size, got = 0, err = 0;
	ULONG port;
	HANDLE h;
	int n;

	if (cap <= 0 || cap > 0xffff)
		return -(int)ERROR_INVALID_PARAMETER;
	size = (DWORD)(sizeof(USB_DESCRIPTOR_REQUEST) + (DWORD)cap);
	if ((req = CoTaskMemAlloc(size)) == NULL)
		return -(int)ERROR_OUTOFMEMORY;
	h = nc_hik_open_hub(link, &port, &err);
	if (h == INVALID_HANDLE_VALUE) {
		CoTaskMemFree(req);
		return -(int)err;
	}
	memset(req, 0, size);
	req->ConnectionIndex = port;
	req->SetupPacket.bmRequest = 0x80;
	req->SetupPacket.bRequest = 0x06;
	req->SetupPacket.wValue = (USHORT)(type << 8 | index);
	req->SetupPacket.wIndex = lang;
	req->SetupPacket.wLength = (USHORT)cap;
	if (!DeviceIoControl(h, IOCTL_USB_GET_DESCRIPTOR_FROM_NODE_CONNECTION, req, size, req,
	    size, &got, NULL)) {
		err = GetLastError();
		CloseHandle(h);
		CoTaskMemFree(req);
		return -(int)err;
	}
	CloseHandle(h);
	n = got > sizeof(USB_DESCRIPTOR_REQUEST) ? (int)(got - sizeof(USB_DESCRIPTOR_REQUEST)) : 0;
	if (n > cap)
		n = cap;
	memcpy(out, req->Data, (size_t)n);
	CoTaskMemFree(req);
	return n;
}

static HRESULT
nc_hik_open_source(const char *id, IMFMediaSource **source)
{
	IMFActivate **devices = NULL;
	UINT32 count = 0, i;
	HRESULT hr = nc_hik_enum(&devices, &count);

	*source = NULL;
	if (FAILED(hr))
		return hr;
	hr = MF_E_NOT_FOUND;
	for (i = 0; i < count; i++) {
		WCHAR *link = NULL;
		UINT32 len;
		char utf8[NC_HIK_ID_MAX];

		if (FAILED(IMFActivate_GetAllocatedString(devices[i],
		    &MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK, &link, &len)))
			continue;
		nc_hik_utf8(link, utf8, NC_HIK_ID_MAX);
		CoTaskMemFree(link);
		if (strcmp(utf8, id) == 0) {
			hr = IMFActivate_ActivateObject(devices[i], &IID_IMFMediaSource, (void **)source);
			break;
		}
	}
	nc_hik_release_all(devices, count);
	return hr;
}

static void
nc_hik_shutdown(IMFMediaSource *source)
{
	if (source != NULL) {
		IMFMediaSource_Shutdown(source);
		IMFMediaSource_Release(source);
	}
}

static HRESULT
nc_hik_ks(struct nc_hik_xu *xu, ULONG id, ULONG flags, void *data, ULONG len, ULONG *got)
{
	KSP_NODE node;

	memset(&node, 0, sizeof(node));
	node.Property.Set = xu->set;
	node.Property.Id = id;
	node.Property.Flags = flags | NC_KSPROPERTY_TYPE_TOPOLOGY;
	node.NodeId = xu->node;
	*got = 0;
	return xu->ks->lpVtbl->KsProperty(xu->ks, (PKSPROPERTY)&node, sizeof(node), data, len, got);
}

void
nc_hik_xu_close(struct nc_hik_xu *xu)
{
	if (xu == NULL)
		return;
	if (xu->ks != NULL)
		xu->ks->lpVtbl->Release(xu->ks);
	nc_hik_shutdown(xu->source);
	CoTaskMemFree(xu);
}

/* Opens the extension unit whose descriptor carries guid (16 bytes, as in
 * the descriptor) and that answers probe as a control selector. NULL with
 * *err set: a negative HRESULT, or MF_E_NOT_FOUND for no such unit. */
struct nc_hik_xu *
nc_hik_xu_open(const char *link, const uint8_t *guid, uint8_t probe, int *err)
{
	struct nc_hik_xu *xu = CoTaskMemAlloc(sizeof(*xu));
	nc_ks_topology *topology = NULL;
	DWORD nodes = 0, i;
	HRESULT hr;
	int found = 0;

	if (xu == NULL) {
		*err = (int)E_OUTOFMEMORY;
		return NULL;
	}
	memset(xu, 0, sizeof(*xu));
	/* The descriptor holds the GUID little-endian, as GUID does in memory. */
	memcpy(&xu->set, guid, sizeof(xu->set));
	hr = nc_hik_open_source(link, &xu->source);
	if (SUCCEEDED(hr))
		hr = IMFMediaSource_QueryInterface(xu->source, &NC_IID_IKsControl, (void **)&xu->ks);
	if (SUCCEEDED(hr))
		hr = IMFMediaSource_QueryInterface(xu->source, &NC_IID_IKsTopologyInfo,
		    (void **)&topology);
	if (SUCCEEDED(hr))
		hr = topology->lpVtbl->get_NumNodes(topology, &nodes);
	/* Topology node ids are not UVC unit ids: the unit is the vendor node that
	 * knows the GUID. A GET of no data is the size query, UVC's GET_LEN. */
	for (i = 0; SUCCEEDED(hr) && i < nodes && !found; i++) {
		GUID type;
		ULONG got;
		HRESULT probed;

		if (FAILED(topology->lpVtbl->get_NodeType(topology, i, &type)) ||
		    !IsEqualGUID(&type, &NC_KSNODETYPE_DEV_SPECIFIC))
			continue;
		xu->node = i;
		probed = nc_hik_ks(xu, probe, NC_KSPROPERTY_TYPE_GET, NULL, 0, &got);
		if (SUCCEEDED(probed) || probed == HRESULT_FROM_WIN32(ERROR_MORE_DATA) ||
		    probed == HRESULT_FROM_WIN32(ERROR_INSUFFICIENT_BUFFER))
			found = 1;
	}
	if (topology != NULL)
		topology->lpVtbl->Release(topology);
	if (SUCCEEDED(hr) && !found)
		hr = MF_E_NOT_FOUND;
	if (FAILED(hr)) {
		*err = (int)hr;
		nc_hik_xu_close(xu);
		return NULL;
	}
	*err = 0;
	return xu;
}

/* The control's length, as GET_LEN gives it; 0 or a negative HRESULT. */
int
nc_hik_xu_len(struct nc_hik_xu *xu, uint8_t selector, uint32_t *len)
{
	ULONG got = 0;
	HRESULT hr = nc_hik_ks(xu, selector, NC_KSPROPERTY_TYPE_GET, NULL, 0, &got);

	*len = (uint32_t)got;
	if (hr == HRESULT_FROM_WIN32(ERROR_MORE_DATA) ||
	    hr == HRESULT_FROM_WIN32(ERROR_INSUFFICIENT_BUFFER))
		hr = S_OK;
	if (SUCCEEDED(hr) && got == 0)
		hr = E_UNEXPECTED;
	return FAILED(hr) ? (int)hr : 0;
}

/* GET_CUR into data; the bytes read, or a negative HRESULT. */
int
nc_hik_xu_get(struct nc_hik_xu *xu, uint8_t selector, uint8_t *data, uint32_t len)
{
	ULONG got = 0;
	HRESULT hr = nc_hik_ks(xu, selector, NC_KSPROPERTY_TYPE_GET, data, len, &got);

	return FAILED(hr) ? (int)hr : (int)got;
}

/* SET_CUR from data; 0 or a negative HRESULT. The property is sent from a
 * copy: the proxy writes to the buffer of a SET too, and data can be read-only. */
int
nc_hik_xu_set(struct nc_hik_xu *xu, uint8_t selector, const uint8_t *data, uint32_t len)
{
	ULONG got = 0;
	BYTE *copy = CoTaskMemAlloc(len > 0 ? len : 1);
	HRESULT hr;

	if (copy == NULL)
		return (int)E_OUTOFMEMORY;
	memcpy(copy, data, len);
	hr = nc_hik_ks(xu, selector, NC_KSPROPERTY_TYPE_SET, copy, len, &got);
	CoTaskMemFree(copy);
	return FAILED(hr) ? (int)hr : 0;
}

static HRESULT STDMETHODCALLTYPE
nc_hik_cb_query(IMFSourceReaderCallback *iface, REFIID riid, void **out)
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
nc_hik_cb_addref(IMFSourceReaderCallback *iface)
{
	return (ULONG)InterlockedIncrement(&((struct nc_hik_callback *)iface)->refs);
}

static ULONG STDMETHODCALLTYPE
nc_hik_cb_release(IMFSourceReaderCallback *iface)
{
	struct nc_hik_callback *cb = (struct nc_hik_callback *)iface;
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
nc_hik_cb_sample(IMFSourceReaderCallback *iface, HRESULT hr, DWORD stream, DWORD flags,
    LONGLONG stamp, IMFSample *sample)
{
	struct nc_hik_callback *cb = (struct nc_hik_callback *)iface;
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
nc_hik_cb_flush(IMFSourceReaderCallback *iface, DWORD stream)
{
	(void)iface;
	(void)stream;
	return S_OK;
}

static HRESULT STDMETHODCALLTYPE
nc_hik_cb_event(IMFSourceReaderCallback *iface, DWORD stream, IMFMediaEvent *event)
{
	(void)iface;
	(void)stream;
	(void)event;
	return S_OK;
}

static IMFSourceReaderCallbackVtbl nc_hik_cb_vtbl = {
	nc_hik_cb_query, nc_hik_cb_addref, nc_hik_cb_release,
	nc_hik_cb_sample, nc_hik_cb_flush, nc_hik_cb_event,
};

static struct nc_hik_callback *
nc_hik_callback_new(void)
{
	struct nc_hik_callback *cb = CoTaskMemAlloc(sizeof(*cb));

	if (cb == NULL)
		return NULL;
	memset(cb, 0, sizeof(*cb));
	cb->ready = CreateEventW(NULL, FALSE, FALSE, NULL);
	if (cb->ready == NULL) {
		CoTaskMemFree(cb);
		return NULL;
	}
	cb->iface.lpVtbl = &nc_hik_cb_vtbl;
	cb->refs = 1;
	InitializeCriticalSection(&cb->lock);
	return cb;
}

/* With a callback the reader is asynchronous, so a read can end on stop. */
static HRESULT
nc_hik_reader(IMFMediaSource *source, struct nc_hik_callback *cb, IMFSourceReader **reader)
{
	IMFAttributes *attrs = NULL;
	HRESULT hr = MFCreateAttributes(&attrs, 2);

	/* Native types only: the bytes are detector counts, not a picture. */
	if (SUCCEEDED(hr))
		hr = IMFAttributes_SetUINT32(attrs, &MF_READWRITE_DISABLE_CONVERTERS, TRUE);
	if (SUCCEEDED(hr))
		hr = IMFAttributes_SetUnknown(attrs, &MF_SOURCE_READER_ASYNC_CALLBACK,
		    (IUnknown *)&cb->iface);
	if (SUCCEEDED(hr))
		hr = MFCreateSourceReaderFromMediaSource(source, attrs, reader);
	if (attrs != NULL)
		IMFAttributes_Release(attrs);
	return hr;
}

static void
nc_hik_describe(IMFMediaType *type, uint32_t index, struct nc_hik_format *f)
{
	GUID subtype;
	UINT64 packed;

	memset(f, 0, sizeof(*f));
	f->index = index;
	if (SUCCEEDED(IMFMediaType_GetGUID(type, &MF_MT_SUBTYPE, &subtype)))
		f->fourcc = nc_hik_fourcc(&subtype);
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

static void
nc_hik_unlock(struct nc_hik_capture *c)
{
	if (c->buffer != NULL) {
		IMFMediaBuffer_Unlock(c->buffer);
		IMFMediaBuffer_Release(c->buffer);
		c->buffer = NULL;
	}
}

void
nc_hik_close(struct nc_hik_capture *c)
{
	if (c == NULL)
		return;
	nc_hik_unlock(c);
	CoTaskMemFree(c->packed);
	if (c->reader != NULL)
		IMFSourceReader_Release(c->reader);
	nc_hik_shutdown(c->source);
	/* The reader holds the callback for as long as it can still call it. */
	if (c->callback != NULL)
		IMFSourceReaderCallback_Release(&c->callback->iface);
	CoTaskMemFree(c);
}

/* The frame rate of a type, 0 for none given. */
static double
nc_hik_fps(const struct nc_hik_format *f)
{
	return f->fps_den == 0 ? 0.0 : (double)f->fps_num / (double)f->fps_den;
}

/* Opens the camera's native type of this fourcc and size, at the frame rate
 * nearest fps; NULL with *err set on failure, MF_E_INVALIDMEDIATYPE for no
 * such type. *chosen describes the type. */
struct nc_hik_capture *
nc_hik_open(const char *link, uint32_t fourcc, uint32_t width, uint32_t height, double fps,
    struct nc_hik_format *chosen, int *err)
{
	struct nc_hik_capture *c = CoTaskMemAlloc(sizeof(*c));
	IMFMediaType *type = NULL, *best = NULL;
	struct nc_hik_format f;
	double best_gap = 0.0;
	DWORD i;
	HRESULT hr;

	memset(chosen, 0, sizeof(*chosen));
	if (c == NULL) {
		*err = (int)E_OUTOFMEMORY;
		return NULL;
	}
	memset(c, 0, sizeof(*c));
	hr = nc_hik_open_source(link, &c->source);
	if (SUCCEEDED(hr) && (c->callback = nc_hik_callback_new()) == NULL)
		hr = E_OUTOFMEMORY;
	if (SUCCEEDED(hr))
		hr = nc_hik_reader(c->source, c->callback, &c->reader);
	for (i = 0; SUCCEEDED(hr); i++) {
		double gap;

		hr = IMFSourceReader_GetNativeMediaType(c->reader,
		    (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, i, &type);
		if (hr == MF_E_NO_MORE_TYPES) {
			hr = S_OK;
			break;
		}
		if (FAILED(hr))
			break;
		nc_hik_describe(type, (uint32_t)i, &f);
		gap = nc_hik_fps(&f) - fps;
		if (gap < 0)
			gap = -gap;
		if (f.fourcc == fourcc && f.width == width && f.height == height &&
		    (best == NULL || gap < best_gap)) {
			if (best != NULL)
				IMFMediaType_Release(best);
			best = type;
			best_gap = gap;
			*chosen = f;
		} else {
			IMFMediaType_Release(type);
		}
		type = NULL;
	}
	if (SUCCEEDED(hr) && best == NULL)
		hr = MF_E_INVALIDMEDIATYPE;
	if (SUCCEEDED(hr))
		hr = IMFSourceReader_SetCurrentMediaType(c->reader,
		    (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, NULL, best);
	if (best != NULL)
		IMFMediaType_Release(best);
	if (FAILED(hr)) {
		*err = (int)hr;
		nc_hik_close(c);
		return NULL;
	}
	*err = 0;
	return c;
}

/* ContiguousCopyTo writes a 2D buffer's rows without their padding. */
static HRESULT
nc_hik_pack(struct nc_hik_capture *c, IMF2DBuffer *b, struct nc_hik_frame *frame)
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

/* Waits up to NC_HIK_READ_WAIT_MS. 0 with *frame valid until the next call or
 * nc_hik_close, 1 for no frame yet, or a negative HRESULT: MF_E_END_OF_STREAM
 * at the end, MF_E_INVALIDMEDIATYPE once the source switched its format. */
int
nc_hik_read(struct nc_hik_capture *c, struct nc_hik_frame *frame)
{
	struct nc_hik_callback *cb = c->callback;
	IMFSample *sample = NULL;
	IMF2DBuffer *b2 = NULL;
	DWORD flags = 0;
	BYTE *data = NULL;
	DWORD max = 0, len = 0;
	HRESULT hr;

	nc_hik_unlock(c);
	if (!c->pending) {
		hr = IMFSourceReader_ReadSample(c->reader,
		    (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, NULL, NULL, NULL, NULL);
		if (FAILED(hr))
			return (int)hr;
		c->pending = 1;
	}
	if (WaitForSingleObject(cb->ready, NC_HIK_READ_WAIT_MS) != WAIT_OBJECT_0)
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
	if (SUCCEEDED(IMFMediaBuffer_QueryInterface(c->buffer, &IID_IMF2DBuffer, (void **)&b2))) {
		hr = nc_hik_pack(c, b2, frame);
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
