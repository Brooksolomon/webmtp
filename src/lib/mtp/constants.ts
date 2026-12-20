
export enum MtpContainerType {
    Undefined = 0,
    Command = 1,
    Data = 2,
    Response = 3,
    Event = 4,
}

export enum MtpOperationCode {
    GetDeviceInfo = 0x1001,
    OpenSession = 0x1002,
    CloseSession = 0x1003,
    GetStorageIDs = 0x1004,
    GetStorageInfo = 0x1005,
    GetNumObjects = 0x1006,
    GetObjectHandles = 0x1007,
    GetObjectInfo = 0x1008,
    GetObject = 0x1009,
    GetThumb = 0x100A,
    DeleteObject = 0x100B,
    SendObjectInfo = 0x100C,
    SendObject = 0x100D,
    InitiateCapture = 0x100E,
    FormatStore = 0x100F,
    ResetDevice = 0x1010,
    SelfTest = 0x1011,
    SetObjectProtection = 0x1012,
    PowerDown = 0x1013,
    GetDevicePropDesc = 0x1014,
    GetDevicePropValue = 0x1015,
    SetDevicePropValue = 0x1016,
    ResetDevicePropValue = 0x1017,
    TerminateOpenCapture = 0x1018,
    MoveObject = 0x1019,
    CopyObject = 0x101A,
    GetPartialObject = 0x101B,
    InitiateOpenCapture = 0x101C,
    GetObjectPropsSupported = 0x9801,
    GetObjectPropDesc = 0x9802,
    GetObjectPropValue = 0x9803,
    SetObjectPropValue = 0x9804,
    GetObjectPropList = 0x9805,
    // Android extension: GetPartialObject with a 64-bit offset.
    GetPartialObject64 = 0x95C1,
}

export enum MtpResponseCode {
    Undefined = 0x2000,
    OK = 0x2001,
    GeneralError = 0x2002,
    SessionNotOpen = 0x2003,
    InvalidTransactionID = 0x2004,
    OperationNotSupported = 0x2005,
    ParameterNotSupported = 0x2006,
    IncompleteTransfer = 0x2007,
    InvalidStorageID = 0x2008,
    InvalidObjectHandle = 0x2009,
    DevicePropNotSupported = 0x200A,
    InvalidObjectFormatCode = 0x200B,
    StoreFull = 0x200C,
    ObjectWriteProtected = 0x200D,
    StoreReadOnly = 0x200E,
    AccessDenied = 0x200F,
    NoThumbnailPresent = 0x2010,
    SelfTestFailed = 0x2011,
    PartialDeletion = 0x2012,
    StoreNotAvailable = 0x2013,
    SpecificationByGroupUnsupported = 0x2014,
    NoValidObjectInfo = 0x2015,
    InvalidCodeFormat = 0x2016,
    UnknownVendorCode = 0x2017,
    CaptureAlreadyTerminated = 0x2018,
    DeviceBusy = 0x2019,
    InvalidParentObject = 0x201A,
    InvalidDevicePropFormat = 0x201B,
    InvalidDevicePropValue = 0x201C,
    InvalidParameter = 0x201D,
    SessionAlreadyOpen = 0x201E,
    TransactionCancelled = 0x201F,
    SpecificationOfDestinationUnsupported = 0x2020,
}

export enum MtpObjectFormat {
    Undefined = 0x3000,
    Association = 0x3001, // Folder
    Script = 0x3002,
    Executable = 0x3003,
    Text = 0x3004,
    HTML = 0x3005,
    DPOF = 0x3006,
    AIFF = 0x3007,
    WAV = 0x3008,
    MP3 = 0x3009,
    AVI = 0x300A,
    MPEG = 0x300B,
    ASF = 0x300C,
    EXIF_JPEG = 0x3801,
    TIFF_EP = 0x3802,
    FlashPix = 0x3803,
    BMP = 0x3804,
    CIFF = 0x3805,
    GIF = 0x3807,
    JFIF = 0x3808,
    PCD = 0x3809,
    PICT = 0x380A,
    PNG = 0x380B,
    TIFF = 0x380D,
    JP2 = 0x380F,
    JPX = 0x3810,
    WMV = 0xB981,
    MP4 = 0xB982,
}

export enum MtpObjectProperty {
    StorageID = 0xDC01,
    ObjectFormat = 0xDC02,
    ObjectSize = 0xDC04,
    ObjectFileName = 0xDC07,
    DateModified = 0xDC09,
    ParentObject = 0xDC0B,
}

export enum MtpAssociationType {
    Undefined = 0x0000,
    GenericFolder = 0x0001,
}

/** Parent handle that addresses the root of a storage. */
export const MTP_ROOT_HANDLE = 0xFFFFFFFF;

/** Largest value of a 32-bit field; MTP uses it for "size unknown or over 4 GB". */
export const MTP_U32_MAX = 0xFFFFFFFF;
