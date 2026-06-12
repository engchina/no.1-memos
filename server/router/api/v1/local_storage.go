package v1

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/pkg/errors"

	"github.com/usememos/memos/internal/profile"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/store"
)

const localAttachmentMovePageSize = 200

func resolveLocalStorageBasePath(profile *profile.Profile, setting *storepb.InstanceStorageSetting) (string, error) {
	localStoragePath := strings.TrimSpace(setting.GetLocalStoragePath())
	if localStoragePath == "" {
		return filepath.Clean(profile.Data), nil
	}
	if strings.ContainsAny(localStoragePath, "{}") {
		return "", errors.New("local storage path cannot contain template variables")
	}

	osPath := filepath.Clean(filepath.FromSlash(localStoragePath))
	if filepath.IsAbs(osPath) {
		return osPath, nil
	}
	if !filepath.IsLocal(osPath) {
		return "", errors.New("local storage path must be absolute or a local relative path")
	}
	return filepath.Clean(filepath.Join(profile.Data, osPath)), nil
}

func resolveLocalAttachmentReference(profile *profile.Profile, reference string) string {
	attachmentPath := filepath.FromSlash(reference)
	if !filepath.IsAbs(attachmentPath) {
		attachmentPath = filepath.Join(profile.Data, attachmentPath)
	}
	return filepath.Clean(attachmentPath)
}

func buildLocalAttachmentStoragePath(
	profile *profile.Profile,
	setting *storepb.InstanceStorageSetting,
	filename string,
	uid string,
) (string, string, error) {
	filepathTemplate := "assets/{timestamp}_{uuid}_{filename}"
	if setting.GetFilepathTemplate() != "" {
		filepathTemplate = setting.GetFilepathTemplate()
	}

	internalPath := filepathTemplate
	if !strings.Contains(internalPath, "{filename}") {
		internalPath = filepath.Join(internalPath, "{filename}")
	}
	internalPath = replaceFilenameWithPathTemplate(internalPath, filename)

	osPath := filepath.Clean(filepath.FromSlash(internalPath))
	if !filepath.IsAbs(osPath) {
		basePath, err := resolveLocalStorageBasePath(profile, setting)
		if err != nil {
			return "", "", err
		}
		osPath = filepath.Join(basePath, osPath)
	}

	osPath = ensureUniqueLocalAttachmentPath(osPath, uid)
	return osPath, filepath.ToSlash(osPath), nil
}

func ensureLocalStorageBasePath(profile *profile.Profile, setting *storepb.InstanceStorageSetting) error {
	basePath, err := resolveLocalStorageBasePath(profile, setting)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(basePath, os.ModePerm); err != nil {
		return errors.Wrap(err, "failed to create local storage path")
	}
	return nil
}

func (s *APIV1Service) moveExistingLocalAttachmentFiles(
	ctx context.Context,
	oldSetting *storepb.InstanceStorageSetting,
	newSetting *storepb.InstanceStorageSetting,
) error {
	oldBasePath, err := resolveLocalStorageBasePath(s.Profile, oldSetting)
	if err != nil {
		return errors.Wrap(err, "failed to resolve old local storage path")
	}
	newBasePath, err := resolveLocalStorageBasePath(s.Profile, newSetting)
	if err != nil {
		return errors.Wrap(err, "failed to resolve new local storage path")
	}
	if sameCleanPath(oldBasePath, newBasePath) {
		return nil
	}
	if err := os.MkdirAll(newBasePath, os.ModePerm); err != nil {
		return errors.Wrap(err, "failed to create new local storage path")
	}

	storageType := storepb.AttachmentStorageType_LOCAL
	limit := localAttachmentMovePageSize
	offset := 0
	for {
		attachments, err := s.Store.ListAttachments(ctx, &store.FindAttachment{
			StorageType: &storageType,
			Limit:       &limit,
			Offset:      &offset,
		})
		if err != nil {
			return errors.Wrap(err, "failed to list local attachments")
		}
		if len(attachments) == 0 {
			return nil
		}

		for _, attachment := range attachments {
			if err := s.moveLocalAttachmentFile(ctx, attachment, oldBasePath, newBasePath); err != nil {
				return errors.Wrapf(err, "failed to move local attachment %q", attachment.UID)
			}
		}

		if len(attachments) < limit {
			return nil
		}
		offset += len(attachments)
	}
}

func (s *APIV1Service) moveLocalAttachmentFile(ctx context.Context, attachment *store.Attachment, oldBasePath, newBasePath string) error {
	sourcePath := resolveLocalAttachmentReference(s.Profile, attachment.Reference)
	relativePath, ok := relativePathForLocalStorageMove(sourcePath, oldBasePath, s.Profile.Data)
	if !ok {
		return nil
	}

	destinationPath := filepath.Join(newBasePath, relativePath)
	if sameCleanPath(sourcePath, destinationPath) {
		return nil
	}
	destinationPath = ensureUniqueLocalAttachmentPath(destinationPath, attachment.UID)

	if err := moveLocalFile(sourcePath, destinationPath); err != nil {
		return err
	}
	reference := filepath.ToSlash(destinationPath)
	return s.Store.UpdateAttachment(ctx, &store.UpdateAttachment{
		ID:        attachment.ID,
		Reference: &reference,
	})
}

func relativePathForLocalStorageMove(sourcePath, oldBasePath, profileDataPath string) (string, bool) {
	if relativePath, ok := relativePathIfDescendant(oldBasePath, sourcePath); ok {
		return relativePath, true
	}
	if !sameCleanPath(oldBasePath, profileDataPath) {
		return relativePathIfDescendant(profileDataPath, sourcePath)
	}
	return "", false
}

func relativePathIfDescendant(basePath, targetPath string) (string, bool) {
	relativePath, err := filepath.Rel(filepath.Clean(basePath), filepath.Clean(targetPath))
	if err != nil || relativePath == "." || filepath.IsAbs(relativePath) {
		return "", false
	}
	if relativePath == ".." || strings.HasPrefix(relativePath, ".."+string(filepath.Separator)) {
		return "", false
	}
	return relativePath, true
}

func moveLocalFile(sourcePath, destinationPath string) error {
	if err := os.MkdirAll(filepath.Dir(destinationPath), os.ModePerm); err != nil {
		return errors.Wrap(err, "failed to create destination directory")
	}
	if err := os.Rename(sourcePath, destinationPath); err == nil {
		return nil
	}
	if err := copyLocalFile(sourcePath, destinationPath); err != nil {
		return err
	}
	if err := os.Remove(sourcePath); err != nil {
		return errors.Wrap(err, "failed to remove source file after copy")
	}
	return nil
}

func copyLocalFile(sourcePath, destinationPath string) error {
	source, err := os.Open(sourcePath)
	if err != nil {
		return errors.Wrap(err, "failed to open source file")
	}
	defer source.Close()

	info, err := source.Stat()
	if err != nil {
		return errors.Wrap(err, "failed to stat source file")
	}

	destination, err := os.OpenFile(destinationPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, info.Mode().Perm())
	if err != nil {
		return errors.Wrap(err, "failed to create destination file")
	}
	removeDestination := true
	defer func() {
		_ = destination.Close()
		if removeDestination {
			_ = os.Remove(destinationPath)
		}
	}()

	if _, err := io.Copy(destination, source); err != nil {
		return errors.Wrap(err, "failed to copy file")
	}
	if err := destination.Close(); err != nil {
		return errors.Wrap(err, "failed to close destination file")
	}
	removeDestination = false
	return nil
}

func sameCleanPath(a, b string) bool {
	a = filepath.Clean(a)
	b = filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}
