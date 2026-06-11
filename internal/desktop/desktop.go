// Package desktop contains helpers for running memos embedded in the
// desktop application, where the server is bound to loopback and used by a
// single local user.
package desktop

import (
	"context"

	"github.com/pkg/errors"
	"golang.org/x/crypto/bcrypt"

	"github.com/usememos/memos/internal/util"
	"github.com/usememos/memos/store"
)

// DefaultUsername is the username of the auto-provisioned local admin.
const DefaultUsername = "memos"

// EnsureAdminUser returns the instance admin, creating one if the instance
// has none yet. The created user gets a random password: local sessions are
// issued automatically in desktop mode, so the password is never used.
func EnsureAdminUser(ctx context.Context, s *store.Store) (*store.User, error) {
	adminRole := store.RoleAdmin
	users, err := s.ListUsers(ctx, &store.FindUser{Role: &adminRole})
	if err != nil {
		return nil, errors.Wrap(err, "failed to list admin users")
	}
	if len(users) > 0 {
		// Pick the earliest-created admin for determinism.
		admin := users[0]
		for _, user := range users[1:] {
			if user.ID < admin.ID {
				admin = user
			}
		}
		return admin, nil
	}

	password, err := util.RandomString(20)
	if err != nil {
		return nil, errors.Wrap(err, "failed to generate random password")
	}
	passwordHash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, errors.Wrap(err, "failed to generate password hash")
	}
	admin, err := s.CreateUser(ctx, &store.User{
		Username:     DefaultUsername,
		Role:         store.RoleAdmin,
		Nickname:     "Memos",
		PasswordHash: string(passwordHash),
	})
	if err != nil {
		return nil, errors.Wrap(err, "failed to create local admin user")
	}
	return admin, nil
}
