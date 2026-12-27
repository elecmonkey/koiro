import { PERMISSIONS } from '@koiro/shared';
import {
  Box,
  Card,
  CardContent,
  Chip,
  Container,
  Divider,
  Stack,
  Typography,
} from '@mui/material';
import { AgentSkillCard } from '@/components/profile/agent-skill-card';
import { AvatarField } from '@/components/profile/avatar-field';
import { DisplayNameField } from '@/components/profile/display-name-field';
import { PasswordCard } from '@/components/profile/password-card';
import { PageHeader } from '@/components/ui/page-header';
import { PageState } from '@/components/ui/page-state';
import { useProfile } from '@/query';
import { pageTitle } from '@/utils/page-title';

export default function ProfilePage() {
  const { data: user, isPending, error } = useProfile();

  return (
    <Box component="main" sx={{ pb: { xs: 4, md: 8 } }}>
      <title>{pageTitle('个人信息')}</title>
      <PageHeader title="个人中心" />
      <Container sx={{ pt: { xs: 2, md: 4 } }}>
        <PageState
          loading={isPending}
          error={error}
          hasData={user !== undefined}
        >
          {user && (
            <Stack spacing={3}>
              <Card>
                <CardContent>
                  <Typography variant="h6" gutterBottom>
                    基本信息
                  </Typography>
                  <Stack spacing={2}>
                    <AvatarField user={user} />
                    <Divider />
                    <Box>
                      <Typography
                        variant="caption"
                        sx={{ color: 'text.secondary' }}
                      >
                        邮箱（不可修改）
                      </Typography>
                      <Typography variant="body1">{user.email}</Typography>
                    </Box>
                    <Divider />
                    <DisplayNameField key={user.displayName} user={user} />
                    <Divider />
                    <Box>
                      <Typography
                        variant="caption"
                        sx={{ color: 'text.secondary' }}
                      >
                        权限
                      </Typography>
                      <Stack
                        direction="row"
                        spacing={0.75}
                        useFlexGap
                        sx={{ flexWrap: 'wrap', mt: 0.75 }}
                      >
                        {user.permissions.map((permission) => (
                          <Chip
                            key={permission}
                            label={PERMISSIONS[permission]}
                            size="small"
                            variant="outlined"
                          />
                        ))}
                      </Stack>
                    </Box>
                    <Divider />
                    <Box>
                      <Typography
                        variant="caption"
                        sx={{ color: 'text.secondary' }}
                      >
                        注册时间
                      </Typography>
                      <Typography variant="body1">
                        {new Date(user.createdAt).toLocaleString('zh-CN')}
                      </Typography>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
              <AgentSkillCard />
              <PasswordCard />
            </Stack>
          )}
        </PageState>
      </Container>
    </Box>
  );
}
