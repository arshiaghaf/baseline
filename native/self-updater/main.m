// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

#import <AppKit/AppKit.h>
#import <Sparkle/Sparkle.h>
#import <Security/Security.h>
#include <stdio.h>
#include <string.h>
#include <libproc.h>
#include <unistd.h>
#include <signal.h>
#include <errno.h>
#include <sys/stat.h>
#import "installGateDriver.h"

#ifndef BASELINE_UPDATE_HOST_IDENTIFIER
#define BASELINE_UPDATE_HOST_IDENTIFIER @"com.arshiaghaf.baseline"
#endif
#ifndef BASELINE_UPDATE_FEED_URL
#define BASELINE_UPDATE_FEED_URL @"https://github.com/arshiaghaf/baseline/releases/latest/download/appcast.xml"
#endif
#ifdef BASELINE_SELF_UPDATE_FIXTURE
#import "selfUpdaterDriver.h"
#endif

static void emit(NSString *event) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:@{@"event": event} options:0 error:NULL];
    NSMutableData *line = [data mutableCopy];
    [line appendData:[@"\n" dataUsingEncoding:NSUTF8StringEncoding]];
    (void)write(STDOUT_FILENO, line.bytes, line.length);
}

static void emitProbeResult(NSString *version) {
    NSDictionary *message = version ? @{@"event": @"probe-result", @"version": version} : @{@"event": @"probe-result"};
    NSData *data = [NSJSONSerialization dataWithJSONObject:message options:0 error:NULL];
    NSMutableData *line = [data mutableCopy];
    [line appendData:[@"\n" dataUsingEncoding:NSUTF8StringEncoding]];
    (void)write(STDOUT_FILENO, line.bytes, line.length);
}

static void emitFailure(NSError *error) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:@{@"event": @"failed", @"code": @(error.code)} options:0 error:NULL];
    NSMutableData *line = [data mutableCopy];
    [line appendData:[@"\n" dataUsingEncoding:NSUTF8StringEncoding]];
    (void)write(STDOUT_FILENO, line.bytes, line.length);
}

// The host is fixed by the helper's embedded location, never by IPC, argv or a feed.
static NSBundle *hostBundle(void) {
    NSURL *url = NSBundle.mainBundle.bundleURL;
    for (NSUInteger i = 0; i < 3; i++) url = url.URLByDeletingLastPathComponent;
    return [NSBundle bundleWithURL:url.URLByResolvingSymlinksInPath];
}

static BOOL parentIsHost(NSBundle *host) {
    char executable[PROC_PIDPATHINFO_MAXSIZE];
    if (proc_pidpath(getppid(), executable, sizeof(executable)) <= 0) return NO;
    NSString *actual = [[NSString stringWithUTF8String:executable] stringByResolvingSymlinksInPath];
    return [actual isEqualToString:host.executableURL.URLByResolvingSymlinksInPath.path];
}

// A user can install a newer build with another installer while Sparkle is
// downloading or Baseline is saving. Do not authorize the staged replacement
// if the host we checked is no longer the app on disk. Read files directly,
// rather than consulting NSBundle's cached info dictionary or cask receipts.
typedef struct {
    struct stat bundle;
    struct stat executable;
    struct stat info;
} HostIdentity;

static BOOL readHostIdentity(NSBundle *host, HostIdentity *identity) {
    const char *appPath = host.bundleURL.fileSystemRepresentation;
    const char *executablePath = host.executableURL.fileSystemRepresentation;
    NSURL *infoURL = [host.bundleURL URLByAppendingPathComponent:@"Contents/Info.plist"];
    return appPath && executablePath && infoURL.fileSystemRepresentation &&
        lstat(appPath, &identity->bundle) == 0 && S_ISDIR(identity->bundle.st_mode) &&
        lstat(executablePath, &identity->executable) == 0 && S_ISREG(identity->executable.st_mode) &&
        lstat(infoURL.fileSystemRepresentation, &identity->info) == 0 && S_ISREG(identity->info.st_mode);
}

static BOOL sameFile(struct stat before, struct stat after) {
    return before.st_dev == after.st_dev && before.st_ino == after.st_ino &&
        before.st_mode == after.st_mode && before.st_size == after.st_size &&
        before.st_mtimespec.tv_sec == after.st_mtimespec.tv_sec &&
        before.st_mtimespec.tv_nsec == after.st_mtimespec.tv_nsec &&
        before.st_ctimespec.tv_sec == after.st_ctimespec.tv_sec &&
        before.st_ctimespec.tv_nsec == after.st_ctimespec.tv_nsec;
}

static BOOL hostIsUnchanged(NSBundle *host, HostIdentity original) {
    HostIdentity current;
    return readHostIdentity(host, &current) && sameFile(original.bundle, current.bundle) &&
        sameFile(original.executable, current.executable) && sameFile(original.info, current.info);
}

static BOOL configurationIsValid(NSBundle *host) {
    NSDictionary *info = host.infoDictionary;
    NSString *key = info[@"SUPublicEDKey"];
    NSData *decoded = [key isKindOfClass:NSString.class] ? [[NSData alloc] initWithBase64EncodedString:key options:0] : nil;
    return [host.bundleIdentifier isEqualToString:BASELINE_UPDATE_HOST_IDENTIFIER] &&
        [info[@"BaselineSignedUpdatesEnabled"] isEqual:@YES] && decoded.length == 32 &&
        [[decoded base64EncodedStringWithOptions:0] isEqualToString:key] &&
        ![key isEqualToString:@"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="] &&
        [info[@"SUFeedURL"] isEqualToString:BASELINE_UPDATE_FEED_URL] &&
        [info[@"SUVerifyUpdateBeforeExtraction"] isEqual:@YES] &&
        [info[@"SURequireSignedFeed"] isEqual:@YES] &&
        [info[@"SUSignedFeedFailureExpirationInterval"] isEqual:@0] &&
        [info[@"SUEnableAutomaticChecks"] isEqual:@NO] &&
        [info[@"SUAutomaticallyUpdate"] isEqual:@NO] &&
        [info[@"SUAllowsAutomaticUpdates"] isEqual:@NO];
}

@interface UpdaterDelegate : NSObject <NSApplicationDelegate, SPUUpdaterDelegate>
@property(nonatomic, strong) SPUUpdater *updater;
@property(nonatomic, strong) BaselineInstallGateDriver *driver;
@property(nonatomic) BOOL installationAuthorized;
@property(nonatomic) BOOL probing;
@property(nonatomic, copy) NSString *probeVersion;
@end

@implementation UpdaterDelegate
- (NSString *)feedURLStringForUpdater:(SPUUpdater *)updater {
    (void)updater;
    return hostBundle().infoDictionary[@"SUFeedURL"];
}
- (BOOL)updater:(SPUUpdater *)updater shouldDownloadReleaseNotesForUpdate:(SUAppcastItem *)updateItem {
    (void)updater; (void)updateItem;
    // The host hides notes in the native alert. Keep publishing authenticated
    // notes for older clients, but avoid requesting them for this one.
    return NO;
}
- (BOOL)isSupportedUpdate:(SUAppcastItem *)item {
    BOOL secureURL = !item.fileURL || [item.fileURL.scheme isEqualToString:@"https"];
#ifdef BASELINE_SELF_UPDATE_FIXTURE
    // Only the separately compiled fixture permits loopback HTTP transport.
    // Archive/feed authentication and bundle signature checks stay mandatory.
    secureURL = secureURL || ([item.fileURL.scheme isEqualToString:@"http"] && [item.fileURL.host isEqualToString:@"127.0.0.1"]);
#endif
    return [item.installationType isEqualToString:@"application"] && secureURL;
}
- (BOOL)updater:(SPUUpdater *)updater shouldProceedWithUpdate:(SUAppcastItem *)item updateCheck:(SPUUpdateCheck)check error:(NSError **)error {
    (void)updater; (void)check;
    if (![self isSupportedUpdate:item]) {
        if (error) *error = [NSError errorWithDomain:@"com.arshiaghaf.baseline.updater" code:1 userInfo:@{NSLocalizedDescriptionKey: @"This update format is not supported. Download the release manually."}];
        return NO;
    }
    return YES;
}
- (void)updater:(SPUUpdater *)updater didFindValidUpdate:(SUAppcastItem *)item {
    (void)updater;
    if (self.probing && item.fileURL && !item.informationOnlyUpdate && [self isSupportedUpdate:item]) {
        self.probeVersion = item.displayVersionString;
    }
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    (void)notification;
    NSBundle *host = hostBundle();
    id<SPUUserDriver> driver;
#ifdef BASELINE_SELF_UPDATE_FIXTURE
    BOOL standardFixture = [NSProcessInfo.processInfo.environment[@"BASELINE_SELF_UPDATE_FIXTURE_MODE"] isEqualToString:@"standard-cancel"];
    driver = (self.probing || standardFixture) ? [[SPUStandardUserDriver alloc] initWithHostBundle:host delegate:nil] : [BaselineFixtureUserDriver new];
#else
    driver = [[SPUStandardUserDriver alloc] initWithHostBundle:host delegate:nil];
#endif
    __weak UpdaterDelegate *weakSelf = self;
    self.driver = [[BaselineInstallGateDriver alloc] initWithDriver:driver request:^{
        // Information-only checks are never permitted to authorize an install.
        if (weakSelf.probing) {
            [weakSelf.driver cancelInstallation];
            emit(@"failed");
            [NSApp terminate:nil];
            return;
        }
        emit(@"restart-request");
        // Saving may legitimately wait for accepted producers. Keep this choice
        // pending until explicit acknowledgement/refusal or parent-pipe EOF.
    }];
    self.updater = [[SPUUpdater alloc] initWithHostBundle:host applicationBundle:host userDriver:self.driver delegate:self];
    NSError *error = nil;
    if (![self.updater startUpdater:&error]) { emitFailure(error); [NSApp terminate:nil]; return; }
    emit(@"checking");
    if (self.probing) [self.updater checkForUpdateInformation];
    else [self.updater checkForUpdates];
#ifdef BASELINE_SELF_UPDATE_FIXTURE
    if (!self.probing && standardFixture) BaselineFixtureDriveStandardCancellation();
#endif
}
- (void)updater:(SPUUpdater *)updater didFinishUpdateCycleForUpdateCheck:(SPUUpdateCheck)check error:(NSError *)error {
    (void)updater;
    BOOL noUpdate = error && [error.domain isEqualToString:SUSparkleErrorDomain] && error.code == SUNoUpdateError;
    if (self.probing) {
        // No badge before the authenticated information check completes. In
        // particular, a feed or network error is not evidence of an update.
        if (check != SPUUpdateCheckUpdateInformation) emit(@"failed");
        else if (error && !noUpdate) emitFailure(error);
        else emitProbeResult(noUpdate ? nil : self.probeVersion);
    } else if (error && !noUpdate) emitFailure(error);
    else emit(@"finished");
    [NSApp terminate:nil];
}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        signal(SIGPIPE, SIG_IGN);
        NSBundle *host = hostBundle();
        BOOL valid = host && configurationIsValid(host);
        if (argc == 2 && strcmp(argv[1], "--validate-config") == 0) { emit(valid ? @"configured" : @"disabled"); return valid ? 0 : 2; }
        BOOL probing = argc == 2 && strcmp(argv[1], "--probe") == 0;
        if (argc != 2 || (!probing && strcmp(argv[1], "--check") != 0) || !valid || !parentIsHost(host)) { emit(@"disabled"); return 2; }
        HostIdentity originalHost;
        if (!readHostIdentity(host, &originalHost)) { emit(@"failed"); return 2; }
        SecStaticCodeRef code = NULL;
        if (SecStaticCodeCreateWithPath((__bridge CFURLRef)host.bundleURL, kSecCSDefaultFlags, &code) != errSecSuccess) return 2;
        OSStatus signature = SecStaticCodeCheckValidity(code, kSecCSCheckAllArchitectures | kSecCSStrictValidate | kSecCSCheckNestedCode, NULL);
        CFRelease(code);
        if (signature != errSecSuccess || !hostIsUnchanged(host, originalHost)) { emit(@"failed"); return 2; }
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        UpdaterDelegate *delegate = [UpdaterDelegate new];
        delegate.probing = probing;
        NSApp.delegate = delegate;
        // Parent commands are private pipe data, not paths, URLs, keys or shell text.
        // Do not block on stdio here: Foundation's XPath parser also locks stdin.
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
            char line[32];
            size_t used = 0;
            for (;;) {
                char byte;
                ssize_t count = read(STDIN_FILENO, &byte, 1);
                if (count < 0 && errno == EINTR) continue;
                if (count <= 0 || used == sizeof(line) - 1) break;
                line[used++] = byte;
                if (byte != '\n') continue;
                line[used] = '\0';
                BOOL allow = !probing && strcmp(line, "install\n") == 0;
                used = 0;
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (allow && !hostIsUnchanged(host, originalHost)) {
                        emit(@"host-changed");
                        [delegate.driver cancelInstallation];
                    } else if (allow && [delegate.driver allowInstallation]) {
                        delegate.installationAuthorized = YES;
                        emit(@"installing");
                    } else { [delegate.driver cancelInstallation]; }
                });
            }
            dispatch_async(dispatch_get_main_queue(), ^{
                if (!delegate.installationAuthorized) [delegate.driver cancelInstallation];
            });
        });
        [NSApp run];
    }
    return 0;
}
